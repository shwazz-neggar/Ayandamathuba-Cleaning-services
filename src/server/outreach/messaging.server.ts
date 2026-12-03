/**
 * The shared conversation pipeline every agent uses. Outbound: guardrails → draft / approval
 * queue / send job. Inbound: dedupe → lead + conversation → hand to JJ.
 */
import type { Json } from "@/integrations/supabase/types";
import {
  normalizeEmail,
  normalizePhone,
  suppressionAddress,
  leadDedupeKey,
} from "@/lib/outreach/normalize";
import {
  allowedFollowups,
  checkChannel,
  checkContent,
  decideSend,
  inQuietHours,
  legalFooter,
  withFooter,
  withOptOut,
} from "@/lib/outreach/policy";
import { convert, parseFx, timezoneFor } from "@/lib/outreach/markets";
import { negotiationFloor } from "@/lib/outreach/pricing";
import {
  stageRank,
  type Conversation,
  type Lead,
  type Mode,
  type Settings,
} from "@/lib/outreach/types";
import { ChannelError, sendViaChannel } from "./channels.server";
import { logActivity, must, notify, type Ctx } from "./ctx.server";
import { enqueue, Reschedule } from "./queue.server";

export async function getSettings(ctx: Ctx): Promise<Settings> {
  return must(
    await ctx.db.from("outreach_settings").select("*").eq("id", 1).single(),
    "load settings",
  );
}

export async function getLead(ctx: Ctx, id: string): Promise<Lead> {
  return must(await ctx.db.from("leads").select("*").eq("id", id).single(), "load lead");
}

export async function updateLead(ctx: Ctx, id: string, patch: Partial<Lead>): Promise<void> {
  must(await ctx.db.from("leads").update(patch).eq("id", id), "update lead");
}

/** Moves a lead forward in the pipeline; never backwards and never to "won" automatically. */
export async function advanceStage(ctx: Ctx, lead: Lead, stage: string): Promise<void> {
  if (stage === "won") return;
  if (lead.stage === "won" || lead.stage === "lost") return;
  if (stage !== "lost" && stageRank(stage) <= stageRank(lead.stage)) return;
  await updateLead(ctx, lead.id, { stage });
  lead.stage = stage;
}

export function addressFor(lead: Lead, channel: string): string | null {
  if (channel === "email") return normalizeEmail(lead.email);
  if (channel === "whatsapp") return normalizePhone(lead.whatsapp ?? lead.phone, lead.country);
  return null; // Messenger/Instagram use page-scoped IDs known only from an existing conversation
}

export async function isSuppressed(
  ctx: Ctx,
  channel: string,
  address: string,
  country: string | null,
): Promise<boolean> {
  const res = await ctx.db
    .from("suppression_list")
    .select("address")
    .eq("address", suppressionAddress(channel, address, country))
    .maybeSingle();
  return !!res.data;
}

export async function ensureConversation(
  ctx: Ctx,
  leadId: string,
  channel: string,
  address: string,
): Promise<Conversation> {
  const existing = await ctx.db
    .from("conversations")
    .select("*")
    .eq("channel", channel)
    .eq("contact_address", address)
    .maybeSingle();
  if (existing.data) return existing.data;
  const ins = await ctx.db
    .from("conversations")
    .insert({ lead_id: leadId, channel, contact_address: address })
    .select("*")
    .single();
  if (ins.error && /duplicate|unique/i.test(ins.error.message)) {
    return must(
      await ctx.db
        .from("conversations")
        .select("*")
        .eq("channel", channel)
        .eq("contact_address", address)
        .single(),
      "load conversation",
    );
  }
  return must(ins, "create conversation");
}

function startOfDayIso(now: Date): string {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

export async function outreachSentToday(ctx: Ctx): Promise<number> {
  const res = await ctx.db
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("direction", "outbound")
    .in("kind", ["first_touch", "followup"])
    .in("status", ["approved", "sending", "sent", "delivered", "read"])
    .gte("created_at", startOfDayIso(ctx.now()));
  return res.count ?? 0;
}

export type OutboundInput = {
  lead: Lead;
  settings: Settings;
  channel: string;
  address: string;
  conversation?: Conversation;
  kind: "first_touch" | "followup" | "reply" | "manual";
  subject: string | null;
  body: string;
  agent: string;
  escalation?: string | null;
  approvalKind?:
    "send_message" | "discount" | "high_value" | "contract" | "refund" | "dispute" | "unusual";
  idempotencyKey?: string;
  ownerApproved?: boolean;
  meta?: Record<string, Json>;
};

export type OutboundResult = {
  status: "queued" | "pending_approval" | "blocked" | "duplicate";
  messageId: string | null;
  reasons: string[];
};

export async function queueOutbound(ctx: Ctx, i: OutboundInput): Promise<OutboundResult> {
  const { lead, settings } = i;
  const conversation =
    i.conversation ?? (await ensureConversation(ctx, lead.id, i.channel, i.address));
  const legal = legalFooter({
    country: lead.country,
    channel: i.channel,
    kind: i.kind,
    businessAddress: settings.business_address,
  });
  const body = withFooter(withOptOut(i.body, i.kind), legal.ok ? legal.footer : null);
  const floor =
    lead.recommended_price != null && lead.min_price != null
      ? negotiationFloor(
          Number(lead.recommended_price),
          Number(lead.min_price),
          Number(settings.max_discount_pct),
        )
      : null;
  const content = checkContent(body, {
    kind: i.kind,
    priceFloor: floor,
    currency: lead.currency,
  });
  const channelRule = checkChannel({
    channel: i.channel,
    kind: i.kind,
    hasAddress: !!i.address,
    consent: lead.contact_consent,
    source: lead.source,
    lastInboundAt: conversation.last_inbound_at,
    now: ctx.now(),
  });
  const channel = legal.ok ? channelRule : ({ ok: false, reason: legal.reason } as const);
  if (!legal.ok)
    await notify(ctx, {
      kind: "setup_needed",
      title: "Add your business address to email US leads",
      body: legal.reason,
      priority: "high",
      dedupeKey: "setup:us-address",
    });
  const decision = decideSend({
    mode: settings.operating_mode as Mode,
    kind: i.kind,
    agentsActive: settings.agents_active,
    optedOut: lead.opted_out,
    suppressed: await isSuppressed(ctx, i.channel, i.address, lead.country),
    channel,
    content,
    escalation: i.escalation ?? null,
    dealValue:
      lead.recommended_price != null
        ? convert(
            Number(lead.recommended_price),
            lead.currency,
            settings.currency,
            parseFx(settings.fx_rates),
            settings.currency,
          )
        : null,
    highValueThreshold: Number(settings.high_value_threshold),
    baseCurrency: settings.currency,
    dailyRemaining: settings.daily_outreach_limit - (await outreachSentToday(ctx)),
    ownerApproved: !!i.ownerApproved,
  });

  if (decision.action === "block") {
    await logActivity(
      ctx,
      i.agent as "AXL",
      "message_blocked",
      `Not sent to ${lead.business_name}: ${decision.reasons.join("; ")}`,
      { level: "warn", leadId: lead.id },
    );
    return { status: "blocked", messageId: null, reasons: decision.reasons };
  }

  const status = decision.action === "send" ? "approved" : "pending_approval";
  const ins = await ctx.db
    .from("messages")
    .insert({
      conversation_id: conversation.id,
      lead_id: lead.id,
      direction: "outbound",
      channel: i.channel,
      subject: i.subject,
      body,
      status,
      agent: i.agent,
      kind: i.kind,
      idempotency_key: i.idempotencyKey ?? null,
      approval_reason: decision.reasons.join("; ") || null,
      meta: {
        ...(i.meta ?? {}),
        owner_approved: !!i.ownerApproved,
        freeform: channel.ok ? channel.freeform : true,
      },
    })
    .select("*")
    .single();
  if (ins.error) {
    if (/duplicate|unique/i.test(ins.error.message))
      return { status: "duplicate", messageId: null, reasons: ["Already drafted or sent"] };
    throw new Error(`save message: ${ins.error.message}`);
  }
  const msg = ins.data;
  if (status === "approved") {
    await enqueue(ctx, "send_message", { messageId: msg.id }, { dedupeKey: `send:${msg.id}` });
    return { status: "queued", messageId: msg.id, reasons: [] };
  }
  const kind =
    i.approvalKind ??
    (content.belowFloor
      ? "discount"
      : decision.reasons.some((r) => r.startsWith("High-value"))
        ? "high_value"
        : "send_message");
  must(
    await ctx.db.from("approvals").insert({
      kind,
      lead_id: lead.id,
      message_id: msg.id,
      title: `${i.agent} → ${lead.business_name} (${i.channel})`,
      reason: decision.reasons.join("; "),
      payload: { kind: i.kind },
    }),
    "create approval",
  );
  await notify(ctx, {
    kind: "approval_needed",
    title: `Approval needed: message to ${lead.business_name}`,
    body: decision.reasons.join("; "),
    priority: kind === "send_message" ? "normal" : "high",
    leadId: lead.id,
  });
  return { status: "pending_approval", messageId: msg.id, reasons: decision.reasons };
}

/** Delivers one approved message. Re-checks the hard rules at the moment of sending. */
export async function sendMessage(ctx: Ctx, messageId: string): Promise<string> {
  const msg = must(
    await ctx.db.from("messages").select("*").eq("id", messageId).single(),
    "load message",
  );
  if (msg.status !== "approved") return `skipped (status ${msg.status})`;
  const [conv, lead, settings] = await Promise.all([
    ctx.db
      .from("conversations")
      .select("*")
      .eq("id", msg.conversation_id)
      .single()
      .then((r) => must(r, "load conversation")),
    getLead(ctx, msg.lead_id),
    getSettings(ctx),
  ]);
  const meta = (msg.meta ?? {}) as Record<string, unknown>;
  if (
    lead.opted_out ||
    (await isSuppressed(ctx, msg.channel, conv.contact_address, lead.country))
  ) {
    must(
      await ctx.db
        .from("messages")
        .update({ status: "rejected", error: "Contact opted out before sending" })
        .eq("id", msg.id),
      "update message",
    );
    return "blocked: opted out";
  }
  if (
    (msg.kind === "first_touch" || msg.kind === "followup") &&
    inQuietHours(
      ctx.now(),
      timezoneFor(lead.country, lead.city, settings.timezone),
      settings.quiet_hours_start,
      settings.quiet_hours_end,
    )
  ) {
    throw new Reschedule(60, "Quiet hours — will send later");
  }
  const claimed = await ctx.db
    .from("messages")
    .update({ status: "sending" })
    .eq("id", msg.id)
    .eq("status", "approved")
    .select("id");
  if (!claimed.data?.length) return "skipped (already being sent)";

  try {
    const inReplyTo = await lastInboundHeader(ctx, conv.id);
    const res = await sendViaChannel(
      ctx,
      msg.channel,
      {
        to: conv.contact_address,
        subject: msg.subject,
        body: msg.body,
        threadId: conv.external_thread_id,
        inReplyTo,
        freeform: meta["freeform"] !== false,
      },
      settings.sender_name,
    );
    const nowIso = ctx.now().toISOString();
    must(
      await ctx.db
        .from("messages")
        .update({ status: "sent", external_id: res.externalId, sent_at: nowIso, error: null })
        .eq("id", msg.id),
      "mark sent",
    );
    must(
      await ctx.db
        .from("conversations")
        .update({
          last_message_at: nowIso,
          ...(res.threadId ? { external_thread_id: res.threadId } : {}),
        })
        .eq("id", conv.id),
      "update conversation",
    );
    const patch: Partial<Lead> = { last_contacted_at: nowIso };
    if (msg.kind === "first_touch" || msg.kind === "followup") {
      const hasReplied = !!lead.last_inbound_at;
      const remaining =
        allowedFollowups(lead.country, settings.max_followups, hasReplied) -
        lead.followup_count -
        (msg.kind === "followup" ? 1 : 0);
      patch.next_followup_at =
        remaining > 0
          ? new Date(
              ctx.now().getTime() + settings.followup_interval_days * 86_400_000,
            ).toISOString()
          : null;
      if (msg.kind === "followup") patch.followup_count = lead.followup_count + 1;
      if (msg.kind === "first_touch" && lead.contact_consent === "unknown")
        patch.contact_consent = "requested";
    }
    await updateLead(ctx, lead.id, patch);
    await advanceStage(ctx, lead, "contacted");
    await logActivity(
      ctx,
      (msg.agent ?? "AXL") as "AXL",
      "message_sent",
      `Sent ${msg.kind.replace("_", " ")} to ${lead.business_name} via ${msg.channel}`,
      { leadId: lead.id },
    );
    return `sent ${res.externalId}`;
  } catch (e) {
    const permanent = e instanceof ChannelError && e.permanent;
    const message = e instanceof Error ? e.message : String(e);
    must(
      await ctx.db
        .from("messages")
        .update({ status: permanent ? "failed" : "approved", error: message.slice(0, 500) })
        .eq("id", msg.id),
      "mark failure",
    );
    if (permanent) {
      await notify(ctx, {
        kind: "integration_failed",
        title: `Message to ${lead.business_name} failed (${msg.channel})`,
        body: message,
        priority: "high",
        leadId: lead.id,
      });
      await logActivity(
        ctx,
        "AXL",
        "send_failed",
        `${msg.channel} rejected message to ${lead.business_name}: ${message}`,
        { level: "error", leadId: lead.id },
      );
      return `failed: ${message}`;
    }
    throw e;
  }
}

async function lastInboundHeader(ctx: Ctx, conversationId: string): Promise<string | null> {
  const r = await ctx.db
    .from("messages")
    .select("meta")
    .eq("conversation_id", conversationId)
    .eq("direction", "inbound")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const meta = (r.data?.meta ?? {}) as Record<string, unknown>;
  return typeof meta["message_id_header"] === "string"
    ? (meta["message_id_header"] as string)
    : null;
}

export type InboundInput = {
  channel: "email" | "whatsapp" | "messenger" | "instagram";
  from: string;
  name: string | null;
  externalId: string;
  threadId: string | null;
  subject: string | null;
  body: string;
  at: string;
  messageIdHeader?: string | null;
};

/** Stores an incoming message and hands it to JJ. Returns null when it is not from a prospect/client. */
export async function ingestInbound(ctx: Ctx, m: InboundInput): Promise<string | null> {
  const dup = await ctx.db
    .from("messages")
    .select("id")
    .eq("channel", m.channel)
    .eq("external_id", m.externalId)
    .maybeSingle();
  if (dup.data) return null;

  const address =
    m.channel === "email"
      ? (normalizeEmail(m.from) ?? m.from)
      : m.channel === "whatsapp"
        ? m.from.replace(/\D/g, "")
        : m.from;
  let conv = (
    await ctx.db
      .from("conversations")
      .select("*")
      .eq("channel", m.channel)
      .eq("contact_address", address)
      .maybeSingle()
  ).data;
  if (!conv && m.channel === "email" && m.threadId) {
    conv = (
      await ctx.db
        .from("conversations")
        .select("*")
        .eq("channel", "email")
        .eq("external_thread_id", m.threadId)
        .maybeSingle()
    ).data;
  }
  let lead: Lead | null = null;
  if (conv) lead = await getLead(ctx, conv.lead_id);
  else if (m.channel === "email") {
    // Only mail from known prospects is read — the rest of the inbox is private and ignored.
    lead = (await ctx.db.from("leads").select("*").eq("email", address).limit(1).maybeSingle())
      .data;
    if (!lead) return null;
  } else {
    if (m.channel === "whatsapp") {
      lead = (
        await ctx.db.from("leads").select("*").eq("dedupe_key", `tel:${address}`).maybeSingle()
      ).data;
    }
    if (!lead) {
      const draft = {
        business_name: m.name ?? `${m.channel} contact`,
        phone: m.channel === "whatsapp" ? `+${address}` : null,
        city: null as string | null,
      };
      const created = await ctx.db
        .from("leads")
        .insert({
          ...draft,
          whatsapp: m.channel === "whatsapp" ? address : null,
          source: "inbound",
          contact_consent: "granted",
          dedupe_key: m.channel === "whatsapp" ? leadDedupeKey(draft) : `${m.channel}:${address}`,
          stage: "replied",
          assigned_agent: "JJ",
        })
        .select("*")
        .single();
      lead =
        created.data ??
        (
          await ctx.db
            .from("leads")
            .select("*")
            .eq(
              "dedupe_key",
              m.channel === "whatsapp" ? leadDedupeKey(draft) : `${m.channel}:${address}`,
            )
            .single()
        ).data;
      if (!lead) throw new Error(`create inbound lead: ${created.error?.message}`);
    }
  }
  if (!conv) conv = await ensureConversation(ctx, lead.id, m.channel, address);

  const ins = await ctx.db
    .from("messages")
    .insert({
      conversation_id: conv.id,
      lead_id: lead.id,
      direction: "inbound",
      channel: m.channel,
      subject: m.subject,
      body: m.body.slice(0, 5000),
      status: "received",
      kind: "inbound",
      external_id: m.externalId,
      meta: { message_id_header: m.messageIdHeader ?? null, sender_name: m.name },
      created_at: m.at,
    })
    .select("id")
    .single();
  if (ins.error) {
    if (/duplicate|unique/i.test(ins.error.message)) return null;
    throw new Error(`store inbound: ${ins.error.message}`);
  }
  await ctx.db
    .from("conversations")
    .update({
      last_inbound_at: m.at,
      last_message_at: m.at,
      ...(m.threadId ? { external_thread_id: m.threadId } : {}),
    })
    .eq("id", conv.id);
  await updateLead(ctx, lead.id, {
    last_inbound_at: m.at,
    next_followup_at: null,
    assigned_agent: "JJ",
  });
  await advanceStage(ctx, lead, "replied");
  await notify(ctx, {
    kind: "new_response",
    title: `New reply from ${lead.business_name}`,
    body: m.body.slice(0, 280),
    leadId: lead.id,
    priority: "normal",
  });
  await logActivity(
    ctx,
    "JJ",
    "inbound_received",
    `${lead.business_name} replied on ${m.channel}`,
    { leadId: lead.id },
  );
  await enqueue(
    ctx,
    "jj_handle_inbound",
    { messageId: ins.data.id },
    { dedupeKey: `jj:${ins.data.id}` },
  );
  return ins.data.id;
}

/** Records an opt-out everywhere so no agent can contact this person again. */
export async function recordOptOut(
  ctx: Ctx,
  lead: Lead,
  channel: string,
  address: string,
  reason: string,
): Promise<void> {
  const nowIso = ctx.now().toISOString();
  await updateLead(ctx, lead.id, {
    opted_out: true,
    opted_out_at: nowIso,
    contact_consent: "refused",
    next_followup_at: null,
    lost_reason: reason,
    needs_human: false,
  });
  const addrs = new Set([suppressionAddress(channel, address, lead.country)]);
  if (lead.email) addrs.add(suppressionAddress("email", lead.email, lead.country));
  const phone = normalizePhone(lead.whatsapp ?? lead.phone, lead.country);
  if (phone) addrs.add(phone);
  for (const a of addrs)
    await ctx.db
      .from("suppression_list")
      .upsert(
        { address: a, reason, lead_id: lead.id },
        { onConflict: "address", ignoreDuplicates: true },
      );
  // Withdraw anything still waiting to go out.
  await ctx.db
    .from("messages")
    .update({ status: "rejected", error: "Contact opted out" })
    .eq("lead_id", lead.id)
    .in("status", ["draft", "pending_approval", "approved"]);
  await ctx.db
    .from("approvals")
    .update({ status: "rejected", decided_at: nowIso })
    .eq("lead_id", lead.id)
    .eq("status", "pending");
  await advanceStage(ctx, lead, "lost");
}
