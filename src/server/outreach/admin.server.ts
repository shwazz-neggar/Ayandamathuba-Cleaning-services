/**
 * Owner actions. Every function here is called only after the caller has been verified as an
 * admin (see admin.functions.ts). They run with the service role so the engine's own checks
 * (opt-outs, channel rules) still apply to owner-approved actions.
 */
import { normalizeEmail, normalizePhone, leadDedupeKey } from "@/lib/outreach/normalize";
import { withOptOut } from "@/lib/outreach/policy";
import { money } from "@/lib/outreach/markets";
import type { Json } from "@/integrations/supabase/types";
import {
  axlFirstTouch,
  doomPlan,
  jonesCreateInvoice,
  jonesDraftQuote,
  jonesPrice,
  zoeDiscover,
  zoeResearch,
} from "./agents.server";
import { channelConfig } from "./channels.server";
import { cronSecret } from "./cron-auth.server";
import { logActivity, must, type Ctx } from "./ctx.server";
import { AI_MODELS } from "./llm.server";
import { advanceStage, getLead, getSettings, queueOutbound, updateLead } from "./messaging.server";
import { agentPerformance, computeKpis } from "./metrics.server";
import { runJobs } from "./queue.server";
import { doomDailyReport, doomReview, HANDLERS } from "./tick.server";

const drain = (ctx: Ctx) => runJobs(ctx, HANDLERS, { maxJobs: 10, budgetMs: 12_000 });

export async function isAdmin(ctx: Ctx, userId: string): Promise<boolean> {
  const r = await ctx.db.rpc("has_role", { _user_id: userId, _role: "admin" });
  return r.data === true;
}

/** First-run setup: becomes admin only with the ADMIN_SETUP_CODE secret, and only while no admin exists. */
export async function claimAdmin(
  ctx: Ctx,
  userId: string,
  code: string,
): Promise<{ ok: boolean; message: string }> {
  const expected = ctx.env["ADMIN_SETUP_CODE"];
  if (!expected)
    return { ok: false, message: "Set the ADMIN_SETUP_CODE secret in your app's settings first." };
  if (!timingSafeEqualStr(code.trim(), expected))
    return { ok: false, message: "That setup code is not correct." };
  const r = await ctx.db.rpc("claim_first_admin", { _user_id: userId });
  if (r.error) return { ok: false, message: r.error.message };
  return r.data
    ? { ok: true, message: "You are now the owner/admin." }
    : { ok: false, message: "An admin already exists. Ask them to add you." };
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function dashboard(ctx: Ctx) {
  const [kpis, agents] = await Promise.all([computeKpis(ctx), agentPerformance(ctx)]);
  return { kpis, agents };
}

/** Which integrations are configured. Reports presence only — never secret values. */
export async function integrations(ctx: Ctx) {
  const e = ctx.env;
  const ch = channelConfig(e);
  const rows = must(await ctx.db.from("integration_status").select("*"), "integration status");
  const st = (p: string) => rows.find((r) => r.provider === p) ?? null;
  const item = (
    id: string,
    label: string,
    configured: boolean,
    needs: string[],
    note: string,
    statusKey = id,
  ) => ({
    id,
    label,
    configured,
    needs: needs.filter((n) => !e[n]),
    note,
    lastStatus: st(statusKey)?.status ?? null,
    lastDetail: st(statusKey)?.detail ?? null,
    checkedAt: st(statusKey)?.checked_at ?? null,
  });
  return [
    item(
      "anthropic",
      "Claude AI (agent reasoning & drafting)",
      !!e["ANTHROPIC_API_KEY"],
      ["ANTHROPIC_API_KEY"],
      "Without it, agents use rule-based scoring, templates and keyword intent detection.",
    ),
    item(
      "google_places",
      "Google Places (ZOE lead discovery)",
      !!e["GOOGLE_PLACES_API_KEY"],
      ["GOOGLE_PLACES_API_KEY"],
      "Without it, add leads manually or convert enquiries.",
    ),
    item(
      "gmail",
      "Gmail (send & read email)",
      ch["email"]!,
      ch["email"] ? [] : ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET"],
      "Add the two Google OAuth secrets, then press Connect Gmail and sign in. Needed for email outreach, replies and owner alerts.",
    ),
    item(
      "whatsapp",
      "WhatsApp Cloud API",
      ch["whatsapp"]!,
      ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "META_APP_SECRET", "META_VERIFY_TOKEN"],
      "Business-initiated messages need opt-in and an approved template (WHATSAPP_TEMPLATE_NAME).",
    ),
    item(
      "meta",
      "Facebook Messenger & Instagram",
      ch["messenger"]!,
      ["META_PAGE_ACCESS_TOKEN", "META_PAGE_ID", "META_APP_SECRET", "META_VERIFY_TOKEN"],
      "Replies only, within 24 hours of the client's last message.",
    ),
    item(
      "cron",
      "Scheduler (cron → /api/cron/tick)",
      !!cronSecret(e),
      cronSecret(e) ? [] : ["CRON_SECRET"],
      "Runs agents every few minutes. Without it, use “Run now” buttons.",
    ),
  ];
}

/** Free connectivity checks (no paid API calls). */
export async function testIntegration(
  ctx: Ctx,
  id: string,
): Promise<{ ok: boolean; detail: string }> {
  const e = ctx.env;
  const record = async (provider: string, ok: boolean, detail: string) => {
    await ctx.db.from("integration_status").upsert(
      {
        provider,
        status: ok ? "connected" : "error",
        detail: detail.slice(0, 500),
        checked_at: ctx.now().toISOString(),
      },
      { onConflict: "provider" },
    );
    return { ok, detail };
  };
  try {
    if (id === "anthropic") {
      if (!e["ANTHROPIC_API_KEY"]) return { ok: false, detail: "ANTHROPIC_API_KEY is not set" };
      const r = await ctx.fetch("https://api.anthropic.com/v1/models?limit=1", {
        headers: { "x-api-key": e["ANTHROPIC_API_KEY"], "anthropic-version": "2023-06-01" },
      });
      return record("anthropic", r.ok, r.ok ? "API key accepted" : `HTTP ${r.status}`);
    }
    if (id === "gmail") {
      if (!channelConfig(e)["email"]) return { ok: false, detail: "Gmail credentials are not set" };
      const r = await ctx.fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: e["GMAIL_CLIENT_ID"]!,
          client_secret: e["GMAIL_CLIENT_SECRET"]!,
          refresh_token: e["GMAIL_REFRESH_TOKEN"]!,
          grant_type: "refresh_token",
        }),
      });
      return record(
        "gmail",
        r.ok,
        r.ok
          ? `Authorised to send as ${e["GMAIL_SENDER"]}`
          : `Token refresh failed (HTTP ${r.status})`,
      );
    }
    if (id === "whatsapp") {
      if (!channelConfig(e)["whatsapp"])
        return { ok: false, detail: "WhatsApp credentials are not set" };
      const r = await ctx.fetch(
        `https://graph.facebook.com/v21.0/${e["WHATSAPP_PHONE_NUMBER_ID"]}?fields=display_phone_number,verified_name`,
        { headers: { authorization: `Bearer ${e["WHATSAPP_TOKEN"]}` } },
      );
      const j = (await r.json().catch(() => ({}))) as {
        display_phone_number?: string;
        verified_name?: string;
      };
      return record(
        "whatsapp",
        r.ok,
        r.ok
          ? `Connected: ${j.verified_name ?? ""} ${j.display_phone_number ?? ""}`.trim()
          : `HTTP ${r.status}`,
      );
    }
    if (id === "meta") {
      if (!channelConfig(e)["messenger"])
        return { ok: false, detail: "Page credentials are not set" };
      const r = await ctx.fetch(
        `https://graph.facebook.com/v21.0/${e["META_PAGE_ID"]}?fields=name`,
        { headers: { authorization: `Bearer ${e["META_PAGE_ACCESS_TOKEN"]}` } },
      );
      const j = (await r.json().catch(() => ({}))) as { name?: string };
      return record("meta", r.ok, r.ok ? `Connected to page ${j.name ?? ""}` : `HTTP ${r.status}`);
    }
    if (id === "google_places")
      return {
        ok: !!e["GOOGLE_PLACES_API_KEY"],
        detail: e["GOOGLE_PLACES_API_KEY"]
          ? "Key is set. It is verified on the first discovery run (each search is a billable call, so there is no free test)."
          : "GOOGLE_PLACES_API_KEY is not set",
      };
    if (id === "cron")
      return {
        ok: !!cronSecret(e),
        detail: cronSecret(e)
          ? "Secret is set; check the last tick time on the dashboard."
          : "CRON_SECRET is not set",
      };
    return { ok: false, detail: "Unknown integration" };
  } catch (err) {
    return record(id, false, err instanceof Error ? err.message : String(err));
  }
}

export type AgentAction =
  | { action: "plan" }
  | { action: "discover"; query?: string }
  | { action: "research" | "price" | "first_touch" | "quote"; leadId: string }
  | { action: "daily_report" | "review" };

/** "Run now" — lets the owner drive agents by hand (the only way they work in Manual mode). */
export async function runAgent(ctx: Ctx, a: AgentAction): Promise<string> {
  let out: string;
  switch (a.action) {
    case "plan": {
      const s = await getSettings(ctx);
      if (!s.agents_active) return "Agents are paused — switch them on first.";
      out = await doomPlan(ctx, { ownerTriggered: true });
      break;
    }
    case "discover":
      out = await zoeDiscover(ctx, a.query ? { query: a.query } : {});
      break;
    case "research":
      out = await zoeResearch(ctx, { leadId: a.leadId });
      break;
    case "price":
      out = await jonesPrice(ctx, { leadId: a.leadId });
      break;
    case "first_touch":
      out = await axlFirstTouch(ctx, { leadId: a.leadId });
      break;
    case "quote":
      out = await jonesDraftQuote(ctx, { leadId: a.leadId, reason: "Requested by the owner" });
      break;
    case "daily_report":
      out = await doomDailyReport(ctx);
      break;
    case "review":
      out = await doomReview(ctx);
      break;
  }
  const r = await drain(ctx);
  return `${out}${r.ran ? ` · processed ${r.ran} follow-on job${r.ran > 1 ? "s" : ""}` : ""}`;
}

/** Owner decision on an approval. Approving a message sends it (subject to opt-out and channel rules). */
export async function decideApproval(
  ctx: Ctx,
  userId: string,
  i: {
    approvalId: string;
    decision: "approve" | "reject";
    editedBody?: string;
    editedSubject?: string;
    note?: string;
  },
): Promise<string> {
  const appr = must(
    await ctx.db.from("approvals").select("*").eq("id", i.approvalId).single(),
    "load approval",
  );
  if (appr.status !== "pending") return `Already ${appr.status}`;
  const nowIso = ctx.now().toISOString();
  const claimed = await ctx.db
    .from("approvals")
    .update({
      status: i.decision === "approve" ? "approved" : "rejected",
      decided_by: userId,
      decided_at: nowIso,
    })
    .eq("id", appr.id)
    .eq("status", "pending")
    .select("id");
  if (!claimed.data?.length) return "Already decided";
  const payload = (appr.payload ?? {}) as Record<string, unknown>;

  if (appr.message_id) {
    const msg = must(
      await ctx.db.from("messages").select("*").eq("id", appr.message_id).single(),
      "load message",
    );
    if (i.decision === "reject") {
      await ctx.db
        .from("messages")
        .update({ status: "rejected", error: i.note ?? "Rejected by owner" })
        .eq("id", msg.id);
      await logActivity(
        ctx,
        "DOOM",
        "owner_rejected",
        `Owner rejected ${msg.kind.replace("_", " ")} to lead`,
        { leadId: msg.lead_id },
      );
      return "Rejected";
    }
    if (msg.status !== "pending_approval") return `Message is ${msg.status}`;
    const lead = await getLead(ctx, msg.lead_id);
    if (lead.opted_out) {
      await ctx.db
        .from("messages")
        .update({ status: "rejected", error: "Contact opted out" })
        .eq("id", msg.id);
      return "Not sent: the contact has opted out";
    }
    const meta: Json = {
      ...((msg.meta ?? {}) as Record<string, Json>),
      owner_approved: true,
      approved_by: userId,
    };
    await ctx.db
      .from("messages")
      .update({
        status: "approved",
        meta,
        ...(i.editedBody?.trim() ? { body: withOptOut(i.editedBody.trim(), msg.kind) } : {}), // outreach keeps its opt-out line
        ...(i.editedSubject?.trim() ? { subject: i.editedSubject.trim() } : {}),
      })
      .eq("id", msg.id);
    if (lead.needs_human) await updateLead(ctx, lead.id, { needs_human: false });
    const { enqueue } = await import("./queue.server");
    await enqueue(ctx, "send_message", { messageId: msg.id }, { dedupeKey: `send:${msg.id}` });
    await drain(ctx);
    const after = must(
      await ctx.db.from("messages").select("status,error").eq("id", msg.id).single(),
      "reload message",
    );
    return after.status === "sent"
      ? "Approved and sent"
      : after.status === "failed"
        ? `Approved, but sending failed: ${after.error}`
        : `Approved — status: ${after.status}${after.error ? ` (${after.error})` : ""}`;
  }

  if (typeof payload["quote_id"] === "string") {
    const quote = must(
      await ctx.db.from("quotes").select("*").eq("id", payload["quote_id"]).single(),
      "load quote",
    );
    if (i.decision === "reject") {
      await ctx.db
        .from("quotes")
        .update({ status: "declined", notes: i.note ?? quote.notes })
        .eq("id", quote.id);
      return "Quote rejected";
    }
    await ctx.db.from("quotes").update({ status: "sent" }).eq("id", quote.id);
    const lead = await getLead(ctx, quote.lead_id);
    await advanceStage(ctx, lead, "negotiating");
    // Send the quote on the lead's most recent conversation, if there is one.
    const conv = (
      await ctx.db
        .from("conversations")
        .select("*")
        .eq("lead_id", lead.id)
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle()
    ).data;
    if (!conv)
      return `Quote ${quote.number} approved. No conversation on record — send it to the client yourself.`;
    const s = await getSettings(ctx);
    const items = (quote.items as { description: string; quantity: number; unit_price: number }[])
      .map(
        (it) =>
          `- ${it.description}: ${money(it.unit_price, quote.currency)}${it.quantity > 1 ? ` × ${it.quantity}` : ""}`,
      )
      .join("\n");
    const body = `Hi ${lead.contact_name ?? "there"},\n\nAs promised, here is our quotation ${quote.number}:\n${items}\nTotal: ${money(quote.total, quote.currency)} (${quote.currency})${quote.valid_until ? `\nValid until: ${quote.valid_until}` : ""}\n\nThe scope is confirmed in writing before any work starts. Just reply to this message to go ahead or if you have any questions.\n\nKind regards,\n${s.sender_name}\nWisdomCorp`;
    const res = await queueOutbound(ctx, {
      lead,
      settings: s,
      channel: conv.channel,
      address: conv.contact_address,
      conversation: conv,
      kind: "reply",
      subject: `Quotation ${quote.number}`,
      body,
      agent: "JONES",
      ownerApproved: true,
      idempotencyKey: `quote:${quote.id}`,
    });
    await drain(ctx);
    return res.status === "blocked"
      ? `Quote approved but not sent: ${res.reasons.join("; ")}`
      : `Quote ${quote.number} approved and sent`;
  }
  return i.decision === "approve" ? "Approved" : "Rejected";
}

export async function sendManualMessage(
  ctx: Ctx,
  userId: string,
  i: { leadId: string; channel: string; address?: string; subject?: string; body: string },
): Promise<string> {
  const lead = await getLead(ctx, i.leadId);
  const s = await getSettings(ctx);
  const conv = (
    await ctx.db
      .from("conversations")
      .select("*")
      .eq("lead_id", lead.id)
      .eq("channel", i.channel)
      .order("last_message_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ).data;
  const address =
    conv?.contact_address ??
    i.address ??
    (i.channel === "email"
      ? normalizeEmail(lead.email)
      : i.channel === "whatsapp"
        ? normalizePhone(lead.whatsapp ?? lead.phone, lead.country)
        : null);
  if (!address) return `No ${i.channel} address for this lead`;
  const res = await queueOutbound(ctx, {
    lead,
    settings: s,
    channel: i.channel,
    address,
    ...(conv ? { conversation: conv } : {}),
    kind: "manual",
    subject: i.subject ?? null,
    body: i.body,
    agent: "OWNER",
    ownerApproved: true,
    meta: { sent_by: userId },
  });
  if (res.status === "blocked") return `Not sent: ${res.reasons.join("; ")}`;
  await drain(ctx);
  const m = res.messageId
    ? (await ctx.db.from("messages").select("status,error").eq("id", res.messageId).single()).data
    : null;
  return m?.status === "sent"
    ? "Sent"
    : `Status: ${m?.status ?? res.status}${m?.error ? ` — ${m.error}` : ""}`;
}

export async function recordPayment(
  ctx: Ctx,
  userId: string,
  i: { invoiceId: string; amount: number; method: string; reference?: string; paidAt?: string },
): Promise<string> {
  if (!(i.amount > 0)) return "Amount must be positive";
  must(
    await ctx.db.from("payments").insert({
      invoice_id: i.invoiceId,
      amount: i.amount,
      method: i.method,
      reference: i.reference ?? null,
      verified_by: userId,
      ...(i.paidAt ? { paid_at: i.paidAt } : {}),
    }),
    "record payment",
  );
  const inv = must(
    await ctx.db.from("invoices").select("*").eq("id", i.invoiceId).single(),
    "reload invoice",
  );
  const lead = await getLead(ctx, inv.lead_id);
  await logActivity(
    ctx,
    "JONES",
    "payment_recorded",
    `Owner recorded ${money(i.amount, inv.currency)} on ${inv.number} — invoice ${inv.status.replace("_", " ")}`,
    { leadId: lead.id },
  );
  if (inv.status === "paid" && lead.stage !== "won") {
    await updateLead(ctx, lead.id, {
      stage: "won",
      actual_value: Number(inv.total),
      needs_human: false,
    });
  }
  return `Invoice ${inv.number} is now ${inv.status.replace("_", " ")}`;
}

export async function invoiceFromQuote(ctx: Ctx, quoteId: string): Promise<string> {
  await ctx.db
    .from("quotes")
    .update({ status: "accepted" })
    .eq("id", quoteId)
    .in("status", ["sent", "pending_approval", "draft"]);
  return jonesCreateInvoice(ctx, { quoteId });
}

export async function decideStrategy(
  ctx: Ctx,
  userId: string,
  i: { id: string; decision: "activate" | "reject" | "retire" },
): Promise<string> {
  const st = must(
    await ctx.db.from("agent_strategies").select("*").eq("id", i.id).single(),
    "load strategy",
  );
  const nowIso = ctx.now().toISOString();
  if (i.decision === "activate") {
    await ctx.db
      .from("agent_strategies")
      .update({ status: "retired" })
      .eq("agent", st.agent)
      .eq("status", "active");
    must(
      await ctx.db
        .from("agent_strategies")
        .update({ status: "active", decided_by: userId, decided_at: nowIso })
        .eq("id", st.id),
      "activate strategy",
    );
    await logActivity(
      ctx,
      "DOOM",
      "strategy_activated",
      `Owner activated strategy for ${st.agent}: ${st.title}`,
    );
    return "Activated";
  }
  must(
    await ctx.db
      .from("agent_strategies")
      .update({
        status: i.decision === "reject" ? "rejected" : "retired",
        decided_by: userId,
        decided_at: nowIso,
      })
      .eq("id", st.id),
    "update strategy",
  );
  return i.decision === "reject" ? "Rejected" : "Retired";
}

export async function convertEnquiry(
  ctx: Ctx,
  enquiryId: string,
): Promise<{ leadId: string; created: boolean }> {
  const { data: e, error } = await ctx.db
    .from("enquiries")
    .select("*")
    .eq("id", enquiryId)
    .single();
  if (error || !e) throw new Error(`load enquiry: ${error?.message ?? "not found"}`);
  const base = {
    business_name: e.business_name || e.full_name,
    phone: e.whatsapp,
    email: e.email,
    city: null as string | null,
    country: "ZA",
  };
  const key = leadDedupeKey(base);
  const existing = (await ctx.db.from("leads").select("id").eq("dedupe_key", key).maybeSingle())
    .data;
  if (existing) return { leadId: existing.id, created: false };
  const lead = must(
    await ctx.db
      .from("leads")
      .insert({
        ...base,
        contact_name: e.full_name,
        whatsapp: e.whatsapp,
        website_url: e.website_url,
        source: "enquiry",
        source_ref: e.reference,
        dedupe_key: key,
        contact_consent: "granted", // they contacted us through the website form
        stage: "interested",
        notes: [
          `Enquiry ${e.reference}: ${e.service}${e.package ? ` (${e.package})` : ""}`,
          e.budget ? `Budget: ${e.budget}` : "",
          e.description,
          e.requirements ?? "",
        ]
          .filter(Boolean)
          .join("\n"),
        assigned_agent: "JONES",
      })
      .select("id")
      .single(),
    "create lead from enquiry",
  );
  await ctx.db.from("enquiries").update({ status: "converted" }).eq("id", e.id);
  await logActivity(
    ctx,
    "DOOM",
    "enquiry_converted",
    `Website enquiry ${e.reference} from ${base.business_name} added to the pipeline`,
    { leadId: lead.id },
  );
  return { leadId: lead.id, created: true };
}

export function modelOptions() {
  return AI_MODELS;
}
