/** Dashboard KPIs and per-agent performance, computed from the shared database. */
import { convert, money, parseFx } from "@/lib/outreach/markets";
import { AGENTS, type AgentName } from "@/lib/outreach/types";
import { must, type Ctx } from "./ctx.server";

export type Kpis = {
  leadsFoundToday: number;
  leadsTotal: number;
  qualified: number;
  contacted: number;
  replied: number;
  interested: number;
  negotiating: number;
  won: number;
  lost: number;
  pendingApprovals: number;
  messagesSentToday: number;
  replyRate: number;
  conversionRate: number;
  pipelineValue: number;
  revenueWon: number;
  revenueCollected: number;
  outstanding: number;
  aiCostMonthUsd: number;
  failedJobs: number;
  /** Currency of every money figure above (the base currency; other currencies converted). */
  currency: string;
};

/** Converts amounts in any market currency into the base currency using the owner's rates. */
export async function baseConverter(ctx: Ctx) {
  const s = must(
    await ctx.db.from("outreach_settings").select("currency,fx_rates").eq("id", 1).single(),
    "settings",
  );
  const fx = parseFx(s.fx_rates);
  return {
    base: s.currency,
    toBase: (amount: number | string | null, currency: string | null) =>
      convert(Number(amount ?? 0), currency ?? s.currency, s.currency, fx, s.currency),
  };
}

const SENT = ["sent", "delivered", "read"];

export async function computeKpis(ctx: Ctx): Promise<Kpis> {
  const now = ctx.now();
  const dayStart = `${now.toISOString().slice(0, 10)}T00:00:00.000Z`;
  const monthStart = `${now.toISOString().slice(0, 7)}-01T00:00:00.000Z`;
  const { base, toBase } = await baseConverter(ctx);
  const leads = must(
    await ctx.db
      .from("leads")
      .select("stage,estimated_value,currency,created_at,last_contacted_at"),
    "leads",
  );
  const count = (s: string) => leads.filter((l) => l.stage === s).length;
  const contactedEver = leads.filter((l) => l.last_contacted_at).length;
  const repliedEver = leads.filter((l) =>
    ["replied", "interested", "negotiating", "won"].includes(l.stage),
  ).length;
  const won = count("won");
  const pipelineValue = leads
    .filter((l) =>
      ["qualified", "contacted", "replied", "interested", "negotiating"].includes(l.stage),
    )
    .reduce((a, l) => a + toBase(l.estimated_value, l.currency), 0);
  const sentToday =
    (
      await ctx.db
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("direction", "outbound")
        .in("status", SENT)
        .gte("sent_at", dayStart)
    ).count ?? 0;
  const approvals =
    (
      await ctx.db
        .from("approvals")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
    ).count ?? 0;
  const invoices = must(
    await ctx.db.from("invoices").select("total,amount_paid,status,currency"),
    "invoices",
  );
  const usage = must(
    await ctx.db.from("api_usage").select("cost_usd").gte("created_at", monthStart),
    "usage",
  );
  const dead =
    (await ctx.db.from("jobs").select("id", { count: "exact", head: true }).eq("status", "dead"))
      .count ?? 0;
  const live = invoices.filter((i) => i.status !== "void");
  return {
    leadsFoundToday: leads.filter((l) => l.created_at >= dayStart).length,
    leadsTotal: leads.length,
    qualified: count("qualified"),
    contacted: count("contacted"),
    replied: count("replied"),
    interested: count("interested"),
    negotiating: count("negotiating"),
    won,
    lost: count("lost"),
    pendingApprovals: approvals,
    messagesSentToday: sentToday,
    replyRate: contactedEver ? Math.round((repliedEver / contactedEver) * 100) : 0,
    conversionRate: contactedEver ? Math.round((won / contactedEver) * 100) : 0,
    pipelineValue: Math.round(pipelineValue),
    revenueWon: Math.round(live.reduce((a, i) => a + toBase(i.total, i.currency), 0)),
    revenueCollected: Math.round(live.reduce((a, i) => a + toBase(i.amount_paid, i.currency), 0)),
    outstanding: Math.round(
      live.reduce(
        (a, i) => a + toBase(Math.max(0, Number(i.total) - Number(i.amount_paid)), i.currency),
        0,
      ),
    ),
    aiCostMonthUsd: Math.round(usage.reduce((a, u) => a + Number(u.cost_usd), 0) * 100) / 100,
    failedJobs: dead,
    currency: base,
  };
}

export type AgentPerf = {
  agent: AgentName;
  actions7d: number;
  errors7d: number;
  metric: string;
  detail: string;
};

export async function agentPerformance(ctx: Ctx): Promise<AgentPerf[]> {
  const since = new Date(ctx.now().getTime() - 7 * 86_400_000).toISOString();
  const acts = must(
    await ctx.db.from("agent_activity").select("agent,action,level").gte("created_at", since),
    "activity",
  );
  const msgs = must(
    await ctx.db
      .from("messages")
      .select("direction,kind,status,agent,intent")
      .gte("created_at", since),
    "messages",
  );
  const leads = must(
    await ctx.db.from("leads").select("lead_score,stage,researched_at").gte("created_at", since),
    "leads",
  );
  const quotes = must(
    await ctx.db.from("quotes").select("status,total,currency").gte("created_at", since),
    "quotes",
  );
  const conv = await baseConverter(ctx);
  const by = (a: string) => acts.filter((x) => x.agent === a);
  const out = msgs.filter((m) => m.direction === "outbound" && SENT.includes(m.status));
  const inbound = msgs.filter((m) => m.direction === "inbound");
  const firstTouches = out.filter((m) => m.kind === "first_touch").length;
  const researched = leads.filter((l) => l.researched_at);
  const avgScore = researched.length
    ? Math.round(researched.reduce((a, l) => a + (l.lead_score ?? 0), 0) / researched.length)
    : 0;
  const positive = inbound.filter((m) =>
    [
      "interested",
      "request_quote",
      "ready_to_buy",
      "request_examples",
      "question_price",
      "book_call",
    ].includes(m.intent ?? ""),
  ).length;
  const jjReplies = out.filter((m) => m.agent === "JJ").length;
  const acceptedQuotes = quotes.filter((q) => q.status === "accepted").length;
  const metrics: Record<AgentName, [string, string]> = {
    DOOM: [
      `${by("DOOM").filter((a) => a.action === "planned").length} plans`,
      "Scheduling runs in the last 7 days",
    ],
    ZOE: [
      `${researched.length} researched`,
      `Average lead score ${avgScore}; ${researched.filter((l) => !["new", "researched"].includes(l.stage)).length} qualified`,
    ],
    AXL: [
      `${firstTouches} first touches`,
      `Reply rate ${firstTouches ? Math.round((inbound.length / firstTouches) * 100) : 0}% (inbound messages ÷ first touches)`,
    ],
    JJ: [
      `${jjReplies} replies sent`,
      `${positive} of ${inbound.length} inbound messages showed buying interest`,
    ],
    JONES: [
      `${quotes.length} quotes`,
      `${acceptedQuotes} accepted; value ${money(
        quotes.reduce((a, q) => a + conv.toBase(q.total, q.currency), 0),
        conv.base,
      )}`,
    ],
  };
  return AGENTS.map((agent) => ({
    agent,
    actions7d: by(agent).length,
    errors7d: by(agent).filter((a) => a.level === "error").length,
    metric: metrics[agent][0],
    detail: metrics[agent][1],
  }));
}
