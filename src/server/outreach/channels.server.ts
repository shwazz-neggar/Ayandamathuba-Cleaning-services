/**
 * Official channel APIs. Each adapter reports whether it is configured; nothing here
 * ever reports success unless the provider's API accepted the message.
 *
 *  Gmail     — Gmail API with an OAuth refresh token (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET,
 *              GMAIL_REFRESH_TOKEN, GMAIL_SENDER).
 *  WhatsApp  — WhatsApp Business Cloud API (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID,
 *              optional WHATSAPP_TEMPLATE_NAME / WHATSAPP_TEMPLATE_LANG for messages outside 24h).
 *  Messenger / Instagram — Messenger Platform Send API with a Page token
 *              (META_PAGE_ACCESS_TOKEN, META_PAGE_ID). Replies only.
 */
import type { Ctx, Env } from "./ctx.server";

const GRAPH = "https://graph.facebook.com/v21.0";

export type SendArgs = {
  to: string;
  subject: string | null;
  body: string;
  threadId: string | null;
  inReplyTo: string | null;
  freeform: boolean;
};
export type SendResult = { externalId: string; threadId: string | null };

export function channelConfig(env: Env) {
  return {
    email: !!(
      env["GMAIL_CLIENT_ID"] &&
      env["GMAIL_CLIENT_SECRET"] &&
      env["GMAIL_REFRESH_TOKEN"] &&
      env["GMAIL_SENDER"]
    ),
    whatsapp: !!(env["WHATSAPP_TOKEN"] && env["WHATSAPP_PHONE_NUMBER_ID"]),
    messenger: !!(env["META_PAGE_ACCESS_TOKEN"] && env["META_PAGE_ID"]),
    instagram: !!(env["META_PAGE_ACCESS_TOKEN"] && env["META_PAGE_ID"]),
  } as Record<string, boolean>;
}

class ChannelError extends Error {
  constructor(
    message: string,
    readonly permanent: boolean,
  ) {
    super(message);
  }
}
export { ChannelError };

async function readError(res: Response): Promise<string> {
  const t = await res.text().catch(() => "");
  return `${res.status} ${t.slice(0, 300)}`;
}

// ───────────── Gmail ─────────────
function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlText(s: string): string {
  return b64url(new TextEncoder().encode(s));
}
export function decodeB64url(s: string): string {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
const encodeHeader = (v: string) =>
  /^[\x20-\x7e]*$/.test(v)
    ? v
    : `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(v)))}?=`;

export function buildRfc822(a: {
  from: string;
  fromName: string;
  to: string;
  subject: string;
  body: string;
  inReplyTo: string | null;
}): string {
  const headers = [
    `From: ${encodeHeader(a.fromName)} <${a.from}>`,
    `To: ${a.to}`,
    `Subject: ${encodeHeader(a.subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
    ...(a.inReplyTo ? [`In-Reply-To: ${a.inReplyTo}`, `References: ${a.inReplyTo}`] : []),
  ];
  return `${headers.join("\r\n")}\r\n\r\n${a.body.replace(/\r?\n/g, "\r\n")}`;
}

async function gmailToken(ctx: Ctx): Promise<string> {
  const res = await ctx.fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: ctx.env["GMAIL_CLIENT_ID"] ?? "",
      client_secret: ctx.env["GMAIL_CLIENT_SECRET"] ?? "",
      refresh_token: ctx.env["GMAIL_REFRESH_TOKEN"] ?? "",
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok)
    throw new ChannelError(
      `Gmail authorisation failed: ${await readError(res)}`,
      res.status === 400 || res.status === 401,
    );
  return ((await res.json()) as { access_token: string }).access_token;
}

async function gmailSend(ctx: Ctx, a: SendArgs, fromName: string): Promise<SendResult> {
  const token = await gmailToken(ctx);
  const raw = b64urlText(
    buildRfc822({
      from: ctx.env["GMAIL_SENDER"] ?? "",
      fromName,
      to: a.to,
      subject: a.subject ?? "WisdomCorp",
      body: a.body,
      inReplyTo: a.inReplyTo,
    }),
  );
  const res = await ctx.fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(a.threadId ? { raw, threadId: a.threadId } : { raw }),
  });
  if (!res.ok)
    throw new ChannelError(
      `Gmail send failed: ${await readError(res)}`,
      res.status >= 400 && res.status < 500 && res.status !== 429,
    );
  const j = (await res.json()) as { id: string; threadId: string };
  return { externalId: j.id, threadId: j.threadId };
}

export type InboundEmail = {
  id: string;
  threadId: string;
  from: string;
  fromName: string | null;
  subject: string;
  messageId: string | null;
  body: string;
  receivedAt: string;
};

/** Recent inbox messages not sent by us. The caller decides which belong to prospects. */
export async function gmailFetchRecent(
  ctx: Ctx,
  knownIds: (ids: string[]) => Promise<Set<string>>,
): Promise<InboundEmail[]> {
  const token = await gmailToken(ctx);
  const auth = { authorization: `Bearer ${token}` };
  const list = await ctx.fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=30&q=${encodeURIComponent("in:inbox -from:me newer_than:3d")}`,
    { headers: auth },
  );
  if (!list.ok) throw new ChannelError(`Gmail list failed: ${await readError(list)}`, false);
  const ids = (((await list.json()) as { messages?: { id: string }[] }).messages ?? []).map(
    (m) => m.id,
  );
  const known = await knownIds(ids);
  const out: InboundEmail[] = [];
  for (const id of ids.filter((i) => !known.has(i))) {
    const r = await ctx.fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`,
      { headers: auth },
    );
    if (!r.ok) continue;
    const m = (await r.json()) as GmailMessage;
    const h = (n: string) =>
      m.payload.headers.find((x) => x.name.toLowerCase() === n)?.value ?? null;
    const fromRaw = h("from") ?? "";
    const email = /<([^>]+)>/.exec(fromRaw)?.[1] ?? fromRaw.trim();
    const name = /^"?([^"<]+?)"?\s*</.exec(fromRaw)?.[1] ?? null;
    out.push({
      id,
      threadId: m.threadId,
      from: email.toLowerCase(),
      fromName: name,
      subject: h("subject") ?? "",
      messageId: h("message-id"),
      body: stripQuoted(extractText(m.payload)),
      receivedAt: new Date(Number(m.internalDate)).toISOString(),
    });
  }
  return out;
}
type GmailPart = {
  mimeType: string;
  body?: { data?: string };
  parts?: GmailPart[];
  headers: { name: string; value: string }[];
};
type GmailMessage = { id: string; threadId: string; internalDate: string; payload: GmailPart };

function extractText(p: GmailPart): string {
  if (p.mimeType === "text/plain" && p.body?.data) return decodeB64url(p.body.data);
  for (const c of p.parts ?? []) {
    const t = extractText({ ...c, headers: c.headers ?? [] });
    if (t) return t;
  }
  if (p.mimeType === "text/html" && p.body?.data)
    return decodeB64url(p.body.data).replace(/<[^>]+>/g, " ");
  return "";
}

/** Drop the quoted history ("On … wrote:") so agents read only the new reply. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r/g, "").split("\n");
  const cut = lines.findIndex(
    (l) =>
      /^On .+wrote:\s*$/.test(l.trim()) ||
      /^-{2,}\s*Original Message/i.test(l.trim()) ||
      l.startsWith(">"),
  );
  return (cut >= 0 ? lines.slice(0, cut) : lines).join("\n").trim().slice(0, 5000);
}

// ───────────── WhatsApp Cloud API ─────────────
async function whatsappSend(ctx: Ctx, a: SendArgs): Promise<SendResult> {
  const to = a.to.replace(/\D/g, "");
  let payload: Record<string, unknown>;
  if (a.freeform) {
    payload = {
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: { body: a.body, preview_url: true },
    };
  } else {
    const name = ctx.env["WHATSAPP_TEMPLATE_NAME"];
    if (!name)
      throw new ChannelError(
        "Outside WhatsApp's 24-hour window an approved template is required — set WHATSAPP_TEMPLATE_NAME",
        true,
      );
    payload = {
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: { name, language: { code: ctx.env["WHATSAPP_TEMPLATE_LANG"] ?? "en" } },
    };
  }
  const res = await ctx.fetch(`${GRAPH}/${ctx.env["WHATSAPP_PHONE_NUMBER_ID"]}/messages`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${ctx.env["WHATSAPP_TOKEN"]}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok)
    throw new ChannelError(
      `WhatsApp send failed: ${await readError(res)}`,
      res.status >= 400 && res.status < 500 && res.status !== 429,
    );
  const j = (await res.json()) as { messages?: { id: string }[] };
  const id = j.messages?.[0]?.id;
  if (!id) throw new ChannelError("WhatsApp did not return a message id", false);
  return { externalId: id, threadId: null };
}

// ───────────── Messenger / Instagram (Send API) ─────────────
async function metaSend(ctx: Ctx, a: SendArgs): Promise<SendResult> {
  const res = await ctx.fetch(`${GRAPH}/${ctx.env["META_PAGE_ID"]}/messages`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${ctx.env["META_PAGE_ACCESS_TOKEN"]}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      recipient: { id: a.to },
      messaging_type: "RESPONSE",
      message: { text: a.body.slice(0, 1000) },
    }),
  });
  if (!res.ok)
    throw new ChannelError(
      `Meta send failed: ${await readError(res)}`,
      res.status >= 400 && res.status < 500 && res.status !== 429,
    );
  const j = (await res.json()) as { message_id?: string };
  if (!j.message_id) throw new ChannelError("Meta did not return a message id", false);
  return { externalId: j.message_id, threadId: null };
}

export async function sendViaChannel(
  ctx: Ctx,
  channel: string,
  a: SendArgs,
  fromName: string,
): Promise<SendResult> {
  if (!channelConfig(ctx.env)[channel])
    throw new ChannelError(
      `${channel} is not connected — add its credentials in Lovable Cloud secrets`,
      true,
    );
  switch (channel) {
    case "email":
      return gmailSend(ctx, a, fromName);
    case "whatsapp":
      return whatsappSend(ctx, a);
    case "messenger":
    case "instagram":
      return metaSend(ctx, a);
    default:
      throw new ChannelError(`Unknown channel ${channel}`, true);
  }
}

// ───────────── Webhook verification ─────────────
export async function verifyMetaSignature(
  appSecret: string,
  rawBody: string,
  header: string | null,
): Promise<boolean> {
  if (!header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)),
  );
  const expected = Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
  const given = header.slice(7).toLowerCase();
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

export type MetaInbound =
  | {
      kind: "message";
      channel: "whatsapp" | "messenger" | "instagram";
      from: string;
      name: string | null;
      externalId: string;
      text: string;
      at: string;
    }
  | { kind: "status"; externalId: string; status: string; error: string | null };

/** Flattens WhatsApp / Messenger / Instagram webhook payloads into one shape. */
export function parseMetaWebhook(body: unknown): MetaInbound[] {
  const out: MetaInbound[] = [];
  const b = body as { object?: string; entry?: Record<string, unknown>[] };
  for (const entry of b.entry ?? []) {
    if (b.object === "whatsapp_business_account") {
      for (const ch of (entry["changes"] as { value?: WaValue }[] | undefined) ?? []) {
        const v = ch.value;
        if (!v) continue;
        const names = new Map((v.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? null]));
        for (const m of v.messages ?? []) {
          const text =
            m.text?.body ??
            m.button?.text ??
            m.interactive?.button_reply?.title ??
            (m.type ? `[${m.type} message]` : "");
          out.push({
            kind: "message",
            channel: "whatsapp",
            from: m.from,
            name: names.get(m.from) ?? null,
            externalId: m.id,
            text,
            at: new Date(Number(m.timestamp) * 1000).toISOString(),
          });
        }
        for (const s of v.statuses ?? [])
          out.push({
            kind: "status",
            externalId: s.id,
            status: s.status,
            error: s.errors?.[0]?.title ?? null,
          });
      }
    } else if (b.object === "page" || b.object === "instagram") {
      for (const ev of (entry["messaging"] as MsgEvent[] | undefined) ?? []) {
        if (!ev.message || ev.message.is_echo || !ev.message.mid) continue;
        out.push({
          kind: "message",
          channel: b.object === "page" ? "messenger" : "instagram",
          from: ev.sender.id,
          name: null,
          externalId: ev.message.mid,
          text: ev.message.text ?? "[attachment]",
          at: new Date(ev.timestamp).toISOString(),
        });
      }
    }
  }
  return out;
}
type WaValue = {
  contacts?: { wa_id: string; profile?: { name?: string } }[];
  messages?: {
    from: string;
    id: string;
    timestamp: string;
    type?: string;
    text?: { body: string };
    button?: { text: string };
    interactive?: { button_reply?: { title: string } };
  }[];
  statuses?: { id: string; status: string; errors?: { title: string }[] }[];
};
type MsgEvent = {
  sender: { id: string };
  timestamp: number;
  message?: { mid?: string; text?: string; is_echo?: boolean };
};
