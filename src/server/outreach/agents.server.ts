/**
 * The five WisdomCorp agents. They share one database (leads, conversations, jobs, activity),
 * so each agent's output is the next agent's input — DOOM schedules, ZOE finds and scores,
 * JONES prices, AXL reaches out, JJ handles replies, and DOOM/JONES act on buying signals.
 */
import { z } from "zod";
import {
  readMessageRules,
  stageForIntent,
  ESCALATION_INTENTS,
  INTENTS,
  type Intent,
} from "@/lib/outreach/intent";
import { approvedFacts } from "@/lib/outreach/knowledge";
import { leadDedupeKey, normalizeEmail } from "@/lib/outreach/normalize";
import {
  allowedFollowups,
  checkChannel,
  complianceProfile,
  OPT_OUT_LINE,
} from "@/lib/outreach/policy";
import { negotiationFloor, pickService, recommendPrice } from "@/lib/outreach/pricing";
import { currencyFor, fxRate, marketFor, money, parseFx } from "@/lib/outreach/markets";
import { scoreLead } from "@/lib/outreach/scoring";
import { type AgentName, type Lead, type Settings } from "@/lib/outreach/types";
import { PORTFOLIO, SERVICES } from "@/lib/content";
import { channelConfig, gmailFetchRecent } from "./channels.server";
import { logActivity, must, notify, setIntegrationStatus, type Ctx } from "./ctx.server";
import { getLlm, type Llm } from "./llm.server";
import {
  addressFor,
  advanceStage,
  getLead,
  getSettings,
  ingestInbound,
  queueOutbound,
  recordOptOut,
  updateLead,
} from "./messaging.server";
import { enqueue } from "./queue.server";
import { analyzeWebsite, searchPlaces } from "./research.server";

// ───────────────────────── shared prompt pieces ─────────────────────────

/** Non-negotiable rules placed first in every agent prompt. Owner strategies come after and cannot override them. */
const HARD_RULES = `NON-NEGOTIABLE RULES (these override any later guidance):
- Only state facts from the APPROVED FACTS section. Never invent clients, projects, testimonials, awards, statistics or results.
- Never promise guarantees, search rankings, sales, traffic or revenue.
- Never state or imply that estimates about a business (size, capacity) are verified facts.
- Never offer a price below the stated floor, never agree to contracts, refunds, legal terms or payment disputes — say the owner will follow up.
- Never pressure, mislead or use false urgency. Respect any request to stop.
- Be honest that you represent WisdomCorp. Keep messages short, warm, specific and in plain, friendly English suited to the client's country.
- Quote prices only in the client's own currency, from the price list in the approved facts.`;

async function activeGuidance(ctx: Ctx, agent: AgentName): Promise<string> {
  const r = await ctx.db
    .from("agent_strategies")
    .select("guidance")
    .eq("agent", agent)
    .eq("status", "active")
    .maybeSingle();
  return r.data
    ? `\nOWNER-APPROVED STRATEGY GUIDANCE (follow it within the rules above):\n${r.data.guidance}`
    : "";
}

/** Price list for a lead's market: South Africa uses pricing_rules, other markets their own prices. */
export async function marketRules(ctx: Ctx, country: string | null, base: string) {
  const rules = must(await ctx.db.from("pricing_rules").select("*"), "load pricing");
  const m = marketFor(country);
  const currency = currencyFor(country, base);
  if (!m || currency === base) return { rules, currency };
  const prices = must(
    await ctx.db.from("market_prices").select("*").eq("country", m.country),
    "load market prices",
  );
  return {
    currency,
    rules: rules.flatMap((r) => {
      const p = prices.find((x) => x.service_slug === r.service_slug);
      return p ? [{ ...r, base_price: p.base_price, min_price: p.min_price }] : [];
    }),
  };
}

async function facts(ctx: Ctx, settings: Settings, lead?: Lead): Promise<string> {
  const { rules, currency } = await marketRules(ctx, lead?.country ?? null, settings.currency);
  return approvedFacts({
    rules,
    websiteUrl: settings.website_url,
    currency,
    country: marketFor(lead?.country)?.label ?? null,
  });
}

const llmFor = (ctx: Ctx, s: Settings): Llm | null => getLlm(ctx, s.ai_model);

const serviceTitle = (slug: string | null) =>
  SERVICES.find((s) => s.slug === slug)?.title ?? "a professional website";

// ───────────────────────── ZOE — discovery & research ─────────────────────────

export function discoveryQueries(s: Settings, day: number): string[] {
  const industries = s.industries.length ? s.industries : ["small businesses"];
  const cities = s.target_cities.length ? s.target_cities : ["Johannesburg"];
  const country = s.target_countries[0] ?? "ZA";
  const all = industries.flatMap((ind) =>
    cities.map((c) => `${ind} in ${c}, ${country === "ZA" ? "South Africa" : country}`),
  );
  // Rotate so each day covers a different slice of the target market.
  return all.map((_, i) => all[(i + day) % all.length]!);
}

export async function zoeDiscover(
  ctx: Ctx,
  p: { query?: string; limit?: number },
): Promise<string> {
  const s = await getSettings(ctx);
  const day = Math.floor(ctx.now().getTime() / 86_400_000);
  const query = p.query ?? discoveryQueries(s, day)[0]!;
  const places = await searchPlaces(ctx, query, p.limit ?? 20);
  await setIntegrationStatus(ctx, "google_places", "connected", null);
  const country = s.target_countries[0] ?? "ZA";
  const city = /\bin ([^,]+)/.exec(query)?.[1]?.trim() ?? null;
  const industry = /^(.+?) in /.exec(query)?.[1] ?? null;
  let added = 0;
  for (const pl of places) {
    if (pl.businessStatus === "CLOSED_PERMANENTLY") continue;
    const exists = await ctx.db
      .from("leads")
      .select("id")
      .eq("source", "google_places")
      .eq("source_ref", pl.placeId)
      .maybeSingle();
    if (exists.data) continue;
    const base = { business_name: pl.name, city, phone: pl.phone, country };
    const res = await ctx.db
      .from("leads")
      .upsert(
        {
          ...base,
          industry: pl.category ?? industry,
          address: pl.address,
          website_url: pl.website,
          google_rating: pl.rating,
          google_reviews: pl.reviews,
          source: "google_places",
          source_ref: pl.placeId,
          dedupe_key: leadDedupeKey(base),
          research_notes: pl.mapsUrl ? `Google Maps: ${pl.mapsUrl}` : null,
          assigned_agent: "ZOE",
        },
        { onConflict: "dedupe_key", ignoreDuplicates: true },
      )
      .select("id");
    for (const row of res.data ?? []) {
      added++;
      await enqueue(ctx, "zoe_research", { leadId: row.id }, { dedupeKey: `research:${row.id}` });
    }
  }
  await logActivity(
    ctx,
    "ZOE",
    "discovered",
    `Searched "${query}": ${places.length} results, ${added} new businesses added`,
  );
  return `${added} new of ${places.length}`;
}

const ResearchSchema = z.object({
  summary: z.string(),
  why_approach: z.string(),
  personalisation_hooks: z.array(z.string()),
});

export async function zoeResearch(ctx: Ctx, p: { leadId: string }): Promise<string> {
  const s = await getSettings(ctx);
  const lead = await getLead(ctx, p.leadId);
  if (lead.opted_out) return "skipped: opted out";
  const web = await analyzeWebsite(ctx, lead.website_url, ctx.now());
  const email = normalizeEmail(lead.email) ?? web.emails[0] ?? null;
  const score = scoreLead({
    website_status: web.status,
    phone: lead.phone,
    email,
    google_rating: lead.google_rating != null ? Number(lead.google_rating) : null,
    google_reviews: lead.google_reviews,
    industry: lead.industry,
    has_social: !!(web.facebook || web.instagram || lead.facebook_url || lead.instagram_url),
    targetIndustries: s.industries,
  });
  const facts = [
    `Business: ${lead.business_name} (${lead.industry ?? "industry unknown"}) in ${lead.city ?? "unknown city"}`,
    `Website: ${lead.website_url ?? "none listed"} — ${web.status}${web.notes.length ? ` (${web.notes.join("; ")})` : ""}`,
    `Public reviews: ${lead.google_reviews ?? "n/a"}, rating ${lead.google_rating ?? "n/a"}`,
    `Contact: ${email ? "email found" : "no email"}, ${lead.phone ? "phone listed" : "no phone"}`,
    `Size: ${score.sizeEstimate}`,
  ];
  let notes = `${facts.join("\n")}\n\nScore ${score.score}/100:\n${score.reasons.map((r) => `${r.points >= 0 ? "+" : ""}${r.points} ${r.factor}: ${r.note}`).join("\n")}`;
  const llm = llmFor(ctx, s);
  if (llm && score.score >= s.min_lead_score) {
    const r = await llm.json({
      agent: "ZOE",
      operation: "research_summary",
      system: `You are ZOE, WisdomCorp's lead researcher.\n${HARD_RULES}${await activeGuidance(ctx, "ZOE")}\nUse only the facts given. Mark anything inferred as an estimate.`,
      messages: [
        {
          role: "user",
          content: `Summarise this prospect in 2 sentences, explain in 1–2 sentences why WisdomCorp should (or should not) approach them, and list up to 3 specific, factual personalisation hooks.\n\n${facts.join("\n")}\nScore reasons: ${score.reasons.map((x) => x.note).join("; ")}`,
        },
      ],
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["summary", "why_approach", "personalisation_hooks"],
        properties: {
          summary: { type: "string" },
          why_approach: { type: "string" },
          personalisation_hooks: { type: "array", items: { type: "string" } },
        },
      },
      parse: ResearchSchema,
    });
    if (r)
      notes = `${r.summary}\nWhy approach: ${r.why_approach}\nHooks: ${r.personalisation_hooks.join("; ")}\n\n${notes}`;
  }
  const qualified = score.score >= s.min_lead_score && (email || lead.phone);
  await updateLead(ctx, lead.id, {
    website_status: web.status,
    email,
    facebook_url: lead.facebook_url ?? web.facebook,
    instagram_url: lead.instagram_url ?? web.instagram,
    lead_score: score.score,
    score_reasons: score.reasons,
    size_estimate: score.sizeEstimate,
    research_notes: notes.slice(0, 6000),
    researched_at: ctx.now().toISOString(),
    assigned_agent: qualified ? "JONES" : "ZOE",
  });
  await advanceStage(ctx, lead, qualified ? "qualified" : "researched");
  if (qualified)
    await enqueue(ctx, "jones_price", { leadId: lead.id }, { dedupeKey: `price:${lead.id}` });
  await logActivity(
    ctx,
    "ZOE",
    "researched",
    `${lead.business_name}: score ${score.score}${qualified ? " — qualified" : " — below threshold"}`,
    { leadId: lead.id },
  );
  if (score.score >= 85)
    await notify(ctx, {
      kind: "hot_lead",
      title: `High-potential lead: ${lead.business_name} (${score.score})`,
      leadId: lead.id,
      priority: "low",
      dedupeKey: `hot:${lead.id}`,
    });
  return `score ${score.score}`;
}

// ───────────────────────── JONES — pricing, quotes, invoices ─────────────────────────

export async function jonesPrice(ctx: Ctx, p: { leadId: string }): Promise<string> {
  const s = await getSettings(ctx);
  const lead = await getLead(ctx, p.leadId);
  const market = await marketRules(ctx, lead.country, s.currency);
  const rules = market.rules.filter((r) => r.active);
  const service =
    lead.recommended_service && rules.some((r) => r.service_slug === lead.recommended_service)
      ? lead.recommended_service
      : pickService(
          lead.website_status,
          s.services_to_promote,
          rules.map((r) => r.service_slug),
        );
  const rule = rules.find((r) => r.service_slug === service);
  if (!rule) return "no active pricing rule";
  const price = recommendPrice({
    rule,
    googleReviews: lead.google_reviews,
    city: lead.city,
    country: lead.country,
    websiteStatus: lead.website_status,
    hourlyCost: Number(s.hourly_cost),
    minMarginPct: Number(s.min_margin_pct),
    currency: market.currency,
    fxToBase: fxRate(parseFx(s.fx_rates), market.currency, s.currency),
    ...(marketFor(lead.country) ? { metros: marketFor(lead.country)!.metros } : {}),
  });
  await updateLead(ctx, lead.id, {
    recommended_service: price.service,
    recommended_price: price.recommended,
    min_price: price.minimum,
    estimated_cost: price.estimatedCost,
    expected_profit: price.expectedProfit,
    price_confidence: price.confidence,
    price_reason: price.reason,
    estimated_value: price.recommended,
    currency: market.currency as Lead["currency"],
    assigned_agent: "AXL",
  });
  await logActivity(
    ctx,
    "JONES",
    "priced",
    `${lead.business_name}: ${rule.label} at ${money(price.recommended, market.currency)} (floor ${money(price.minimum, market.currency)}, ${price.confidence}% confidence)`,
    { leadId: lead.id },
  );
  return money(price.recommended, market.currency);
}

export async function jonesDraftQuote(
  ctx: Ctx,
  p: { leadId: string; reason: string; price?: number },
): Promise<string> {
  const s = await getSettings(ctx);
  let lead = await getLead(ctx, p.leadId);
  const open = await ctx.db
    .from("quotes")
    .select("id,number")
    .eq("lead_id", lead.id)
    .in("status", ["draft", "pending_approval", "sent"])
    .limit(1)
    .maybeSingle();
  if (open.data) return `existing quote ${open.data.number}`;
  if (lead.recommended_price == null) {
    await jonesPrice(ctx, { leadId: lead.id });
    lead = await getLead(ctx, lead.id);
  }
  const unit = p.price ?? Number(lead.recommended_price ?? 0);
  if (!unit) return "no price available";
  const items = [
    { description: serviceTitle(lead.recommended_service), quantity: 1, unit_price: unit },
  ];
  const validUntil = new Date(ctx.now().getTime() + 14 * 86_400_000).toISOString().slice(0, 10);
  const q = must(
    await ctx.db
      .from("quotes")
      .insert({
        lead_id: lead.id,
        items,
        subtotal: unit,
        total: unit,
        currency: lead.currency,
        status: "pending_approval",
        valid_until: validUntil,
        notes: p.reason,
      })
      .select("id,number")
      .single(),
    "create quote",
  );
  const high =
    unit * fxRate(parseFx(s.fx_rates), lead.currency, s.currency) >= Number(s.high_value_threshold);
  must(
    await ctx.db.from("approvals").insert({
      kind: high ? "high_value" : "quote",
      lead_id: lead.id,
      title: `Quote ${q.number} for ${lead.business_name}: ${money(unit, lead.currency)}`,
      reason: `${p.reason}. Quotes are offers, so they always need your approval before sending.`,
      payload: { quote_id: q.id },
    }),
    "create quote approval",
  );
  await logActivity(
    ctx,
    "JONES",
    "quote_drafted",
    `Drafted quote ${q.number} for ${lead.business_name} (${money(unit, lead.currency)})`,
    { leadId: lead.id },
  );
  return q.number;
}

/** Invoices are created from accepted quotes, by the owner's action. */
export async function jonesCreateInvoice(ctx: Ctx, p: { quoteId: string }): Promise<string> {
  const quote = must(
    await ctx.db.from("quotes").select("*").eq("id", p.quoteId).single(),
    "load quote",
  );
  const existing = await ctx.db
    .from("invoices")
    .select("number")
    .eq("quote_id", quote.id)
    .maybeSingle();
  if (existing.data) return existing.data.number;
  const due = new Date(ctx.now().getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
  const inv = must(
    await ctx.db
      .from("invoices")
      .insert({
        lead_id: quote.lead_id,
        quote_id: quote.id,
        items: quote.items,
        total: quote.total,
        currency: quote.currency,
        status: "issued",
        due_date: due,
        issued_at: ctx.now().toISOString(),
      })
      .select("id,number")
      .single(),
    "create invoice",
  );
  const lead = await getLead(ctx, quote.lead_id);
  await notify(ctx, {
    kind: "invoice_created",
    title: `Invoice ${inv.number} created for ${lead.business_name}`,
    body: `${money(quote.total, quote.currency)}, due ${due}`,
    leadId: lead.id,
    priority: "normal",
  });
  await logActivity(
    ctx,
    "JONES",
    "invoice_created",
    `Invoice ${inv.number} (${money(quote.total, quote.currency)}) for ${lead.business_name}`,
    { leadId: lead.id },
  );
  return inv.number;
}

// ───────────────────────── AXL — first touch & follow-ups ─────────────────────────

const DraftSchema = z.object({ subject: z.string(), body: z.string() });
const draftJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["subject", "body"],
  properties: { subject: { type: "string" }, body: { type: "string" } },
};

export function templateFirstTouch(lead: Lead, s: Settings): { subject: string; body: string } {
  const consentFirst = complianceProfile(lead.country) === "consent_first";
  const observation =
    lead.website_status === "none"
      ? `I couldn't find a website for ${lead.business_name}`
      : lead.website_status === "outdated"
        ? `I noticed ${lead.business_name}'s website could work better on phones`
        : `I came across ${lead.business_name}${lead.city ? ` in ${lead.city}` : ""}`;
  const ask = consentFirst
    ? "Would you be open to me sending a short overview with a few examples? If not, no problem at all."
    : "Would you be open to a quick chat this week about what that could look like?";
  return {
    subject: `A website idea for ${lead.business_name}`,
    body: `Hi ${lead.contact_name ?? "there"},\n\nMy name is ${s.sender_name} from WisdomCorp, ${(lead.country ?? "ZA").toUpperCase() === "ZA" ? "a South African web development studio" : "a web development studio building websites for businesses in the UAE, the US and South Africa"}. ${observation}, and I think ${serviceTitle(lead.recommended_service).toLowerCase()} could help customers find and contact you more easily.\n\n${ask}\n\nKind regards,\n${s.sender_name}\nWisdomCorp${s.website_url ? `\n${s.website_url}` : ""}`,
  };
}

export async function chooseChannel(
  ctx: Ctx,
  lead: Lead,
  s: Settings,
  kind: "first_touch" | "followup",
): Promise<{ channel: string; address: string } | { reason: string }> {
  const connected = channelConfig(ctx.env);
  const reasons: string[] = [];
  for (const ch of s.preferred_channels) {
    const address = addressFor(lead, ch);
    const c = checkChannel({
      channel: ch,
      kind,
      hasAddress: !!address,
      consent: lead.contact_consent,
      source: lead.source,
      lastInboundAt: lead.last_inbound_at,
      now: ctx.now(),
    });
    if (!c.ok) {
      reasons.push(c.reason);
      continue;
    }
    if (!connected[ch]) {
      reasons.push(`${ch} is not connected`);
      continue;
    }
    return { channel: ch, address: address! };
  }
  return { reason: reasons.join("; ") || "No preferred channels configured" };
}

export async function axlFirstTouch(ctx: Ctx, p: { leadId: string }): Promise<string> {
  const s = await getSettings(ctx);
  const lead = await getLead(ctx, p.leadId);
  if (
    lead.opted_out ||
    ["contacted", "replied", "interested", "negotiating", "won", "lost"].includes(lead.stage)
  )
    return `skipped: ${lead.stage}`;
  const pick = await chooseChannel(ctx, lead, s, "first_touch");
  if ("reason" in pick) {
    await updateLead(ctx, lead.id, {
      needs_human: true,
      notes: `${lead.notes ? `${lead.notes}\n` : ""}AXL: no permitted automatic channel (${pick.reason}). Consider calling ${lead.phone ?? "them"} yourself.`,
    });
    await logActivity(ctx, "AXL", "no_channel", `${lead.business_name}: ${pick.reason}`, {
      level: "warn",
      leadId: lead.id,
    });
    return `no channel: ${pick.reason}`;
  }
  let draft = templateFirstTouch(lead, s);
  const llm = llmFor(ctx, s);
  if (llm) {
    const profile = complianceProfile(lead.country);
    const r = await llm.json({
      agent: "AXL",
      operation: "first_touch",
      system: `You are AXL, WisdomCorp's outreach specialist.\n${HARD_RULES}${await activeGuidance(ctx, "AXL")}\n\nAPPROVED FACTS:\n${await facts(ctx, s, lead)}`,
      messages: [
        {
          role: "user",
          content: `Write a first ${pick.channel === "email" ? "email" : "WhatsApp message"} to this business.\n\nPROSPECT RESEARCH:\n${lead.research_notes ?? ""}\nRecommended service: ${serviceTitle(lead.recommended_service)}\nSender name: ${s.sender_name}${s.website_url ? `, website ${s.website_url}` : ""}\n\n${
            profile === "consent_first"
              ? "COMPLIANCE: This is a one-time approach in a consent-based jurisdiction (e.g. POPIA). Introduce WisdomCorp honestly, mention one specific observation, and ASK whether they would like to receive information. Do not pitch prices or send a hard sell."
              : "Introduce WisdomCorp, make one specific observation, explain the benefit in one or two sentences and suggest a short call."
          }\nUnder 120 words. No price. Do not include an opt-out line — it is appended automatically. Return a subject line too (used for email only).`,
        },
      ],
      schema: draftJsonSchema,
      parse: DraftSchema,
      effort: "medium",
    });
    if (r) draft = r;
  }
  const res = await queueOutbound(ctx, {
    lead,
    settings: s,
    channel: pick.channel,
    address: pick.address,
    kind: "first_touch",
    subject: draft.subject,
    body: draft.body,
    agent: "AXL",
    idempotencyKey: `first_touch:${lead.id}`,
  });
  await logActivity(
    ctx,
    "AXL",
    "first_touch",
    `${lead.business_name}: first message ${res.status.replace("_", " ")} (${pick.channel})`,
    { leadId: lead.id },
  );
  return res.status;
}

export async function axlFollowup(ctx: Ctx, p: { leadId: string }): Promise<string> {
  const s = await getSettings(ctx);
  const lead = await getLead(ctx, p.leadId);
  if (lead.opted_out || lead.stage !== "contacted") return `skipped: ${lead.stage}`;
  const allowed = allowedFollowups(lead.country, s.max_followups, !!lead.last_inbound_at);
  if (lead.followup_count >= allowed) {
    await updateLead(ctx, lead.id, { next_followup_at: null });
    return "no follow-ups allowed";
  }
  const conv = (
    await ctx.db
      .from("conversations")
      .select("*")
      .eq("lead_id", lead.id)
      .order("last_message_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ).data;
  if (!conv) return "no conversation";
  const n = lead.followup_count + 1;
  let draft = {
    subject: `Re: A website idea for ${lead.business_name}`,
    body: `Hi ${lead.contact_name ?? "there"},\n\nJust following up on my earlier message about ${serviceTitle(lead.recommended_service).toLowerCase()} for ${lead.business_name}. Happy to share a few examples of our work if that's useful.\n\nKind regards,\n${s.sender_name}`,
  };
  const llm = llmFor(ctx, s);
  if (llm) {
    const history = must(
      await ctx.db
        .from("messages")
        .select("direction,body,created_at")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: true })
        .limit(10),
      "load history",
    );
    const r = await llm.json({
      agent: "AXL",
      operation: "followup",
      system: `You are AXL, WisdomCorp's outreach specialist.\n${HARD_RULES}${await activeGuidance(ctx, "AXL")}\n\nAPPROVED FACTS:\n${await facts(ctx, s, lead)}`,
      messages: [
        {
          role: "user",
          content: `Write follow-up #${n} (under 70 words) to ${lead.business_name}. Do not repeat earlier wording; add one new, useful point. No opt-out line.\n\nEARLIER MESSAGES:\n${history.map((m) => `[${m.direction}] ${m.body}`).join("\n---\n")}`,
        },
      ],
      schema: draftJsonSchema,
      parse: DraftSchema,
    });
    if (r) draft = r;
  }
  const res = await queueOutbound(ctx, {
    lead,
    settings: s,
    channel: conv.channel,
    address: conv.contact_address,
    conversation: conv,
    kind: "followup",
    subject: draft.subject,
    body: draft.body,
    agent: "AXL",
    idempotencyKey: `followup:${lead.id}:${n}`,
  });
  if (res.status !== "blocked") await updateLead(ctx, lead.id, { next_followup_at: null });
  return res.status;
}

// ───────────────────────── JJ — conversations & negotiation ─────────────────────────

const ReplySchema = z.object({
  intent: z.enum(INTENTS),
  sentiment: z.enum(["positive", "neutral", "negative"]),
  needs_human: z.boolean(),
  human_reason: z.string(),
  reply: z.string(),
  offered_price: z.number().nullable(),
});
const replyJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["intent", "sentiment", "needs_human", "human_reason", "reply", "offered_price"],
  properties: {
    intent: { type: "string", enum: [...INTENTS] },
    sentiment: { type: "string", enum: ["positive", "neutral", "negative"] },
    needs_human: { type: "boolean" },
    human_reason: { type: "string" },
    reply: { type: "string" },
    offered_price: { type: ["number", "null"] },
  },
};

export function templateReply(intent: Intent, lead: Lead, s: Settings): string | null {
  const sign = `\n\nKind regards,\n${s.sender_name}\nWisdomCorp`;
  if (intent === "request_examples") {
    const items = PORTFOLIO.map(
      (p) => `- ${p.name} (${p.status})${p.externalUrl ? `: ${p.externalUrl}` : ""}`,
    ).join("\n");
    return `Hi ${lead.contact_name ?? "there"},\n\nOf course — here are some examples of our work:\n${items}${s.website_url ? `\n\nYou can see more at ${s.website_url}/portfolio.` : ""}\nConcept and demo projects are labelled as such.${sign}`;
  }
  if (intent === "question_price" && lead.recommended_price != null) {
    return `Hi ${lead.contact_name ?? "there"},\n\nThanks for asking. For a business like ${lead.business_name}, ${serviceTitle(lead.recommended_service).toLowerCase()} typically comes to around ${money(lead.recommended_price, lead.currency)}. The final scope and price are confirmed in a written quote before any work starts. Would you like me to prepare one?${sign}`;
  }
  return null;
}

export async function jjHandleInbound(ctx: Ctx, p: { messageId: string }): Promise<string> {
  const s = await getSettings(ctx);
  const msg = must(
    await ctx.db.from("messages").select("*").eq("id", p.messageId).single(),
    "load inbound",
  );
  const conv = must(
    await ctx.db.from("conversations").select("*").eq("id", msg.conversation_id).single(),
    "load conversation",
  );
  const lead = await getLead(ctx, msg.lead_id);
  const rules = readMessageRules(msg.body);

  if (rules.optOut) {
    await recordOptOut(ctx, lead, conv.channel, conv.contact_address, "Asked not to be contacted");
    await ctx.db
      .from("messages")
      .update({ intent: "opt_out", sentiment: "negative" })
      .eq("id", msg.id);
    await ctx.db.from("conversations").update({ status: "closed" }).eq("id", conv.id);
    await logActivity(
      ctx,
      "JJ",
      "opt_out",
      `${lead.business_name} opted out — added to do-not-contact list`,
      { leadId: lead.id },
    );
    return "opt-out recorded";
  }

  const floor =
    lead.recommended_price != null && lead.min_price != null
      ? negotiationFloor(
          Number(lead.recommended_price),
          Number(lead.min_price),
          Number(s.max_discount_pct),
        )
      : null;
  const llm = llmFor(ctx, s);
  let reading: z.infer<typeof ReplySchema> | null = null;
  if (llm) {
    const history = must(
      await ctx.db
        .from("messages")
        .select("direction,body,created_at,status")
        .eq("conversation_id", conv.id)
        .in("status", ["sent", "delivered", "read", "received"])
        .order("created_at", { ascending: true })
        .limit(30),
      "load history",
    );
    reading = await llm.json({
      agent: "JJ",
      operation: "reply",
      system: `You are JJ, WisdomCorp's client relations lead. You reply to prospects on ${conv.channel}.\n${HARD_RULES}${await activeGuidance(ctx, "JJ")}\n\nAPPROVED FACTS:\n${await facts(ctx, s, lead)}\n\nPRICING FOR THIS CLIENT (private — never reveal the floor): recommended ${lead.recommended_price != null ? money(lead.recommended_price, lead.currency) : "not set"} for ${serviceTitle(lead.recommended_service)}; lowest you may offer ${floor != null ? money(floor, lead.currency) : "not set"}. Always use ${lead.currency}. If they push below the floor, explore a smaller scope (e.g. landing page or fewer pages) instead, or say the owner will review.\n\nRead the whole conversation, never ask for information already given, don't repeat earlier phrasing. Set needs_human=true for complaints, legal or contract matters, refunds/disputes, unusual requests, or anything you can't answer from the facts. offered_price = the price you offer in your reply, or null.`,
      messages: [
        {
          role: "user",
          content: `CONVERSATION with ${lead.business_name} (oldest first):\n${history.map((m) => `[${m.direction === "inbound" ? "CLIENT" : "WISDOMCORP"} ${m.created_at.slice(0, 16)}] ${m.body}`).join("\n---\n")}\n\nWrite WisdomCorp's next reply to the latest client message (or an empty reply if none is appropriate).`,
        },
      ],
      schema: replyJsonSchema,
      parse: ReplySchema,
      effort: "medium",
    });
  }

  // Safety-critical readings from the rules always win over the model.
  const intent: Intent =
    ESCALATION_INTENTS.has(rules.intent) || rules.decline
      ? rules.intent
      : (reading?.intent ?? rules.intent);
  let escalation =
    rules.escalate ??
    (ESCALATION_INTENTS.has(intent) ? "Sensitive request — needs your attention" : null) ??
    (reading?.needs_human ? reading.human_reason || "JJ is unsure how to respond" : null);
  await ctx.db
    .from("messages")
    .update({ intent, sentiment: reading?.sentiment ?? null })
    .eq("id", msg.id);

  if (rules.decline) {
    await updateLead(ctx, lead.id, { lost_reason: "Not interested", next_followup_at: null });
    await advanceStage(ctx, lead, "lost");
    await ctx.db.from("conversations").update({ status: "closed" }).eq("id", conv.id);
    await logActivity(
      ctx,
      "JJ",
      "declined",
      `${lead.business_name} is not interested — closed politely, no further follow-ups`,
      { leadId: lead.id },
    );
    return "declined";
  }

  const stage = stageForIntent(intent);
  if (stage) await advanceStage(ctx, lead, stage);
  if (intent === "interested" || intent === "request_examples" || intent === "question_price") {
    await notify(ctx, {
      kind: "hot_prospect",
      title: `${lead.business_name} is interested`,
      body: msg.body.slice(0, 200),
      leadId: lead.id,
      priority: "normal",
      dedupeKey: `interested:${lead.id}`,
    });
  }

  // DOOM coordinates buying signals with JONES.
  if (intent === "ready_to_buy" || intent === "request_quote")
    await doomOnBuyingSignal(ctx, lead, intent, msg.body);

  const replyText = reading?.reply?.trim() || templateReply(intent, lead, s) || "";
  if (reading?.offered_price != null && floor != null && reading.offered_price < floor)
    escalation =
      escalation ??
      `Discount beyond approved limit (offered ${money(reading.offered_price, lead.currency)}, floor ${money(floor, lead.currency)})`;

  if (escalation) {
    await updateLead(ctx, lead.id, { needs_human: true, assigned_agent: "HUMAN" });
    await ctx.db.from("conversations").update({ status: "needs_human" }).eq("id", conv.id);
    await notify(ctx, {
      kind: "escalation",
      title: `${lead.business_name} needs you: ${escalation}`,
      body: msg.body.slice(0, 300),
      leadId: lead.id,
      priority: "high",
    });
  }
  if (!replyText) {
    if (!escalation) {
      await updateLead(ctx, lead.id, { needs_human: true });
      await notify(ctx, {
        kind: "reply_needed",
        title: `Reply needed for ${lead.business_name}`,
        body: llm
          ? "JJ could not draft a reply."
          : "No AI key configured, so JJ can only answer price and example questions automatically.",
        leadId: lead.id,
        priority: "normal",
      });
    }
    await logActivity(
      ctx,
      "JJ",
      "read_reply",
      `${lead.business_name}: ${intent.replace(/_/g, " ")}${escalation ? ` — escalated (${escalation})` : " — waiting for your reply"}`,
      { leadId: lead.id },
    );
    return `no draft (${intent})`;
  }
  const res = await queueOutbound(ctx, {
    lead,
    settings: s,
    channel: conv.channel,
    address: conv.contact_address,
    conversation: conv,
    kind: "reply",
    subject: msg.subject
      ? msg.subject.startsWith("Re:")
        ? msg.subject
        : `Re: ${msg.subject}`
      : null,
    body: replyText,
    agent: "JJ",
    escalation,
    ...(escalation?.startsWith("Discount")
      ? { approvalKind: "discount" as const }
      : ESCALATION_INTENTS.has(intent)
        ? {
            approvalKind: (intent === "dispute_refund"
              ? "dispute"
              : intent === "contract"
                ? "contract"
                : "unusual") as "dispute",
          }
        : {}),
    idempotencyKey: `reply:${msg.id}`,
  });
  await logActivity(
    ctx,
    "JJ",
    "replied",
    `${lead.business_name}: ${intent.replace(/_/g, " ")} → reply ${res.status.replace("_", " ")}`,
    { leadId: lead.id },
  );
  return `${intent}: ${res.status}`;
}

// ───────────────────────── DOOM — coordination ─────────────────────────

export async function doomOnBuyingSignal(
  ctx: Ctx,
  lead: Lead,
  intent: Intent,
  text: string,
): Promise<void> {
  const ready = intent === "ready_to_buy";
  await notify(ctx, {
    kind: ready ? "ready_to_buy" : "quote_request",
    title: ready
      ? `${lead.business_name} is ready to proceed`
      : `${lead.business_name} asked for a quotation`,
    body: text.slice(0, 300),
    leadId: lead.id,
    priority: "high",
    dedupeKey: `${intent}:${lead.id}:${ctx.now().toISOString().slice(0, 10)}`,
  });
  await logActivity(
    ctx,
    "DOOM",
    "buying_signal",
    `${lead.business_name}: ${ready ? "ready to buy" : "quote requested"} — asked JONES to prepare a quote for your approval`,
    { leadId: lead.id },
  );
  await jonesDraftQuote(ctx, {
    leadId: lead.id,
    reason: ready ? "Client said they are ready to proceed" : "Client requested a quotation",
  });
}

/** Called on every scheduler tick: decides what each agent should do next. */
/** `ownerTriggered`: the owner pressed "Run now", which is the instruction Manual mode waits for. */
export async function doomPlan(ctx: Ctx, opts: { ownerTriggered?: boolean } = {}): Promise<string> {
  const s = await getSettings(ctx);
  if (!s.agents_active) return "agents paused";
  if (s.operating_mode === "manual" && !opts.ownerTriggered)
    return "manual mode: waiting for your instructions";
  const now = ctx.now();
  const today = now.toISOString().slice(0, 10);
  const dayStart = `${today}T00:00:00.000Z`;
  const planned: string[] = [];

  // ZOE: discovery up to the daily target.
  if (ctx.env["GOOGLE_PLACES_API_KEY"]) {
    const found =
      (
        await ctx.db
          .from("leads")
          .select("id", { count: "exact", head: true })
          .eq("source", "google_places")
          .gte("created_at", dayStart)
      ).count ?? 0;
    if (found < s.daily_lead_target) {
      const day = Math.floor(now.getTime() / 86_400_000);
      const queries = discoveryQueries(s, day);
      const slot = now.getUTCHours() % queries.length;
      if (
        await enqueue(
          ctx,
          "zoe_discover",
          { query: queries[slot]!, limit: Math.min(20, s.daily_lead_target - found) },
          { dedupeKey: `discover:${today}:${now.getUTCHours()}` },
        )
      )
        planned.push("discovery");
    }
  }
  // ZOE: research new leads.
  const fresh = must(
    await ctx.db.from("leads").select("id").eq("stage", "new").eq("opted_out", false).limit(10),
    "new leads",
  );
  for (const l of fresh)
    await enqueue(ctx, "zoe_research", { leadId: l.id }, { dedupeKey: `research:${l.id}` });
  if (fresh.length) planned.push(`${fresh.length} research`);
  // JONES: price qualified leads.
  const unpriced = must(
    await ctx.db
      .from("leads")
      .select("id")
      .eq("stage", "qualified")
      .is("recommended_price", null)
      .limit(10),
    "unpriced",
  );
  for (const l of unpriced)
    await enqueue(ctx, "jones_price", { leadId: l.id }, { dedupeKey: `price:${l.id}` });
  // AXL: first touches within the daily limit.
  const pending =
    (
      await ctx.db
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("direction", "outbound")
        .eq("kind", "first_touch")
        .in("status", ["pending_approval", "approved", "sending", "sent"])
        .gte("created_at", dayStart)
    ).count ?? 0;
  const room = s.daily_outreach_limit - pending;
  if (room > 0) {
    const ready = must(
      await ctx.db
        .from("leads")
        .select("id")
        .eq("stage", "qualified")
        .eq("opted_out", false)
        .eq("needs_human", false)
        .not("recommended_price", "is", null)
        .gte("lead_score", s.min_lead_score)
        .order("lead_score", { ascending: false })
        .limit(room),
      "ready leads",
    );
    for (const l of ready)
      await enqueue(ctx, "axl_first_touch", { leadId: l.id }, { dedupeKey: `first:${l.id}` });
    if (ready.length) planned.push(`${ready.length} first touches`);
  }
  // AXL: follow-ups that are due.
  const due = must(
    await ctx.db
      .from("leads")
      .select("id")
      .eq("stage", "contacted")
      .eq("opted_out", false)
      .lte("next_followup_at", now.toISOString())
      .limit(10),
    "due follow-ups",
  );
  for (const l of due)
    await enqueue(ctx, "axl_followup", { leadId: l.id }, { dedupeKey: `followup:${l.id}` });
  if (due.length) planned.push(`${due.length} follow-ups`);
  // DOOM: daily report and weekly review.
  await enqueue(ctx, "doom_daily_report", {}, { dedupeKey: `report:${today}` });
  const week = `${now.getUTCFullYear()}-w${Math.floor((now.getTime() / 86_400_000 + 3) / 7)}`;
  await enqueue(ctx, "doom_review", {}, { dedupeKey: `review:${week}` });
  if (planned.length)
    await logActivity(ctx, "DOOM", "planned", `Assigned work: ${planned.join(", ")}`);
  return planned.join(", ") || "nothing to do";
}

export async function pollEmail(ctx: Ctx): Promise<string> {
  if (!channelConfig(ctx.env)["email"]) return "email not connected";
  try {
    const mails = await gmailFetchRecent(ctx, async (ids) => {
      if (!ids.length) return new Set();
      const r = await ctx.db
        .from("messages")
        .select("external_id")
        .eq("channel", "email")
        .in("external_id", ids);
      return new Set((r.data ?? []).map((x) => x.external_id ?? ""));
    });
    let stored = 0;
    for (const m of mails) {
      const id = await ingestInbound(ctx, {
        channel: "email",
        from: m.from,
        name: m.fromName,
        externalId: m.id,
        threadId: m.threadId,
        subject: m.subject,
        body: m.body,
        at: m.receivedAt,
        messageIdHeader: m.messageId,
      });
      if (id) stored++;
    }
    await setIntegrationStatus(ctx, "gmail", "connected", null);
    return `${stored} new replies`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await setIntegrationStatus(ctx, "gmail", "error", msg);
    await notify(ctx, {
      kind: "integration_failed",
      title: "Gmail connection problem",
      body: msg,
      priority: "high",
      dedupeKey: `gmail-error:${ctx.now().toISOString().slice(0, 13)}`,
    });
    throw e;
  }
}
