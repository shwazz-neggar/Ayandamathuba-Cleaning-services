/** Meta (WhatsApp Cloud API, Messenger, Instagram) webhook processing. */
import { parseMetaWebhook, verifyMetaSignature } from "./channels.server";
import { logActivity, notify, setIntegrationStatus, type Ctx } from "./ctx.server";
import { ingestInbound } from "./messaging.server";
import { runJobs } from "./queue.server";
import { HANDLERS } from "./tick.server";

/** GET handshake: Meta sends hub.challenge, which we echo back only if the verify token matches. */
export function verifyMetaSubscription(env: Ctx["env"], url: URL): Response {
  const expected = env["META_VERIFY_TOKEN"];
  if (!expected) return new Response("META_VERIFY_TOKEN is not configured", { status: 503 });
  const ok =
    url.searchParams.get("hub.mode") === "subscribe" &&
    url.searchParams.get("hub.verify_token") === expected;
  return ok
    ? new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 })
    : new Response("Forbidden", { status: 403 });
}

const STATUS_MAP: Record<string, string> = {
  sent: "sent",
  delivered: "delivered",
  read: "read",
  failed: "failed",
};

export async function handleMetaEvent(
  ctx: Ctx,
  rawBody: string,
  signature: string | null,
): Promise<Response> {
  const secret = ctx.env["META_APP_SECRET"];
  if (!secret) return new Response("META_APP_SECRET is not configured", { status: 503 });
  if (!(await verifyMetaSignature(secret, rawBody, signature)))
    return new Response("Invalid signature", { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const events = parseMetaWebhook(body);
  let stored = 0;
  for (const ev of events) {
    if (ev.kind === "status") {
      const status = STATUS_MAP[ev.status];
      if (!status) continue;
      const upd = await ctx.db
        .from("messages")
        .update({ status, ...(ev.error ? { error: ev.error } : {}) })
        .eq("external_id", ev.externalId)
        .eq("direction", "outbound")
        .select("lead_id");
      if (status === "failed" && upd.data?.[0]) {
        await notify(ctx, {
          kind: "integration_failed",
          title: "A WhatsApp message could not be delivered",
          body: ev.error ?? "Delivery failed",
          leadId: upd.data[0].lead_id,
          priority: "high",
        });
      }
      continue;
    }
    const id = await ingestInbound(ctx, {
      channel: ev.channel,
      from: ev.from,
      name: ev.name,
      externalId: ev.externalId,
      threadId: null,
      subject: null,
      body: ev.text,
      at: ev.at,
    });
    if (id) stored++;
  }
  if (events.length)
    await setIntegrationStatus(
      ctx,
      events.some((e) => e.kind === "message" && e.channel === "whatsapp") ? "whatsapp" : "meta",
      "connected",
      null,
    );
  if (stored) {
    await logActivity(
      ctx,
      "JJ",
      "webhook",
      `Received ${stored} new message${stored > 1 ? "s" : ""} from Meta`,
    );
    // Reply promptly instead of waiting for the next scheduler tick.
    await runJobs(ctx, HANDLERS, { maxJobs: 5, budgetMs: 8_000 });
  }
  return new Response("OK", { status: 200 });
}
