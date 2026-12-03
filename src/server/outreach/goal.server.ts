/** Profit goals: loads real data for the planner and turns its actions into tasks. */
import { planGoal, type GoalPlan, type MarketDeal } from "@/lib/outreach/goal";
import { fxRate, marketFor, MARKETS, parseFx } from "@/lib/outreach/markets";
import { SERVICES } from "@/lib/content";
import { marketRules } from "./agents.server";
import { must, type Ctx } from "./ctx.server";
import { getSettings } from "./messaging.server";

export type GoalView = {
  goal: {
    id: string;
    title: string;
    target: number;
    currency: string;
    deadline: string;
    startsAt: string;
  } | null;
  plan: GoalPlan | null;
};

/** Typical deal per target market: the business website, priced from that market's list. */
async function marketDeals(ctx: Ctx): Promise<MarketDeal[]> {
  const s = await getSettings(ctx);
  const fx = parseFx(s.fx_rates);
  const countries = s.target_countries.length ? s.target_countries : Object.keys(MARKETS);
  const out: MarketDeal[] = [];
  for (const c of countries) {
    const { rules, currency } = await marketRules(ctx, c, s.currency);
    const rule =
      rules.find((r) => r.active && r.service_slug === "business-website") ??
      rules.find((r) => r.active && r.service_slug === "small-business-website");
    if (!rule) continue;
    const cost =
      (Number(rule.est_hours) * Number(s.hourly_cost)) / fxRate(fx, currency, s.currency);
    out.push({
      country: c,
      label: marketFor(c)?.label ?? c,
      service: SERVICES.find((x) => x.slug === rule.service_slug)?.title ?? rule.label,
      price: Number(rule.base_price),
      profit: Math.round(Number(rule.base_price) - cost),
      currency,
    });
  }
  return out;
}

export async function goalView(ctx: Ctx): Promise<GoalView> {
  const g = await ctx.db.from("goals").select("*").eq("status", "active").maybeSingle();
  if (!g.data) return { goal: null, plan: null };
  const s = await getSettings(ctx);
  const [leads, invoices, payments, approvals, enquiries] = await Promise.all([
    ctx.db
      .from("leads")
      .select(
        "id,business_name,stage,country,currency,recommended_price,expected_profit,needs_human,last_contacted_at",
      ),
    ctx.db.from("invoices").select("id,number,lead_id,total,amount_paid,currency,status"),
    ctx.db.from("payments").select("invoice_id,amount").gte("created_at", g.data.starts_at),
    ctx.db.from("approvals").select("id", { count: "exact", head: true }).eq("status", "pending"),
    ctx.db.from("enquiries").select("id", { count: "exact", head: true }).eq("status", "new"),
  ]);
  const L = must(leads, "leads");
  const plan = planGoal({
    goal: {
      target: Number(g.data.target_profit),
      currency: g.data.currency,
      startsAt: g.data.starts_at,
      deadline: g.data.deadline,
    },
    now: ctx.now(),
    base: s.currency,
    fx: parseFx(s.fx_rates),
    leads: L.map((l) => ({
      ...l,
      recommended_price: l.recommended_price == null ? null : Number(l.recommended_price),
      expected_profit: l.expected_profit == null ? null : Number(l.expected_profit),
    })),
    invoices: must(invoices, "invoices").map((v) => ({
      ...v,
      total: Number(v.total),
      amount_paid: Number(v.amount_paid),
    })),
    payments: must(payments, "payments").map((p) => ({ ...p, amount: Number(p.amount) })),
    pendingApprovals: approvals.count ?? 0,
    newEnquiries: enquiries.count ?? 0,
    history: {
      contacted: L.filter((l) => l.last_contacted_at).length,
      replied: L.filter((l) => ["replied", "interested", "negotiating", "won"].includes(l.stage))
        .length,
      won: L.filter((l) => l.stage === "won").length,
    },
    dailyOutreachLimit: s.daily_outreach_limit,
    marketDeals: await marketDeals(ctx),
  });
  return {
    goal: {
      id: g.data.id,
      title: g.data.title,
      target: Number(g.data.target_profit),
      currency: g.data.currency,
      deadline: g.data.deadline,
      startsAt: g.data.starts_at,
    },
    plan,
  };
}

export async function setGoal(
  ctx: Ctx,
  userId: string,
  i: { title: string; target: number; currency: "ZAR" | "USD" | "AED"; deadline: string },
): Promise<string> {
  if (new Date(i.deadline).getTime() <= ctx.now().getTime())
    throw new Error("The deadline must be in the future");
  must(
    await ctx.db.from("goals").update({ status: "archived" }).eq("status", "active"),
    "archive old goal",
  );
  must(
    await ctx.db.from("goals").insert({
      title: i.title,
      target_profit: i.target,
      currency: i.currency,
      deadline: i.deadline,
      starts_at: ctx.now().toISOString(),
      created_by: userId,
    }),
    "save goal",
  );
  return "Goal saved";
}

/** Creates a task for each top planner action (once per action and goal). */
export async function planToTasks(ctx: Ctx, userId: string): Promise<string> {
  const v = await goalView(ctx);
  if (!v.goal || !v.plan) return "No active goal";
  const rows = v.plan.actions.map((a) => ({
    title: a.title.slice(0, 200),
    details: a.detail,
    priority: a.priority,
    assignee: userId,
    created_by: userId,
    source: "planner",
    lead_id: a.leadId ?? null,
    due_at: v.goal!.deadline,
    dedupe_key: `goal:${v.goal!.id}:${a.key}`,
  }));
  const r = must(
    await ctx.db
      .from("tasks")
      .upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true })
      .select("id"),
    "create tasks",
  );
  return `${r.length} new task${r.length === 1 ? "" : "s"} added`;
}
