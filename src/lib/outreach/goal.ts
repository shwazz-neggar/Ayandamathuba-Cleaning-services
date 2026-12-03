/**
 * Profit goal planner (e.g. "$3,000 profit by Monday"). Works from real CRM data only:
 * profit already collected, the weighted pipeline, unpaid invoices and historical rates.
 * It ranks concrete actions and says honestly whether the goal is realistic.
 */
import { convert, money, type FxRates } from "./markets";

// Rough chance that a lead at each stage turns into paid work. Used for weighting only.
export const STAGE_PROBABILITY: Record<string, number> = {
  new: 0.01,
  researched: 0.02,
  qualified: 0.03,
  contacted: 0.05,
  replied: 0.15,
  interested: 0.3,
  negotiating: 0.55,
  won: 0.9,
  lost: 0,
};

export type GoalLead = {
  id: string;
  business_name: string;
  stage: string;
  country: string | null;
  currency: string;
  recommended_price: number | null;
  expected_profit: number | null;
  needs_human: boolean;
};
export type GoalInvoice = {
  id: string;
  number: string;
  lead_id: string;
  total: number;
  amount_paid: number;
  currency: string;
  status: string;
};
export type MarketDeal = {
  country: string;
  label: string;
  service: string;
  price: number;
  profit: number;
  currency: string;
};

/** Expected pipeline must exceed the remaining gap by this factor to count as on track. */
const ON_TRACK_CUSHION = 1.25;

export type GoalInput = {
  goal: { target: number; currency: string; startsAt: string; deadline: string };
  now: Date;
  base: string;
  fx: FxRates;
  leads: GoalLead[];
  invoices: GoalInvoice[];
  /** Payments received since the goal started. */
  payments: { invoice_id: string; amount: number }[];
  pendingApprovals: number;
  newEnquiries: number;
  history: { contacted: number; replied: number; won: number };
  dailyOutreachLimit: number;
  marketDeals: MarketDeal[];
};

export type GoalAction = {
  key: string;
  title: string;
  detail: string;
  /** Expected profit from this action, in the goal currency (0 when it only unblocks others). */
  value: number;
  priority: "high" | "normal";
  who: "sales" | "finance" | "owner";
  leadId?: string;
};

export type GoalPlan = {
  target: number;
  currency: string;
  realized: number;
  weighted: number;
  warm: number;
  gap: number;
  progressPct: number;
  daysLeft: number;
  hoursLeft: number;
  feasibility: "achieved" | "on_track" | "stretch" | "unlikely" | "ended";
  summary: string;
  bestMarket: (MarketDeal & { profitInGoal: number; dealsNeeded: number }) | null;
  cold: {
    replyRate: number;
    closeRate: number;
    contactsNeeded: number;
    daysAtLimit: number;
    fromHistory: boolean;
  } | null;
  actions: GoalAction[];
};

const DEFAULT_MARGIN = 0.6;

export function planGoal(i: GoalInput): GoalPlan {
  const cur = i.goal.currency;
  const toGoal = (amount: number, currency: string) => convert(amount, currency, cur, i.fx, i.base);
  const fmt = (n: number) => money(Math.round(n), cur);
  const leadById = new Map(i.leads.map((l) => [l.id, l]));
  const margin = (l: GoalLead | undefined) =>
    l && l.recommended_price && l.expected_profit != null && Number(l.recommended_price) > 0
      ? Math.min(1, Math.max(0, Number(l.expected_profit) / Number(l.recommended_price)))
      : DEFAULT_MARGIN;
  const profitOf = (l: GoalLead) =>
    l.expected_profit != null ? toGoal(Number(l.expected_profit), l.currency) : 0;

  // Profit already earned: payments since the start × that deal's margin.
  const invById = new Map(i.invoices.map((v) => [v.id, v]));
  const realized = i.payments.reduce((a, p) => {
    const inv = invById.get(p.invoice_id);
    if (!inv) return a;
    return a + toGoal(Number(p.amount), inv.currency) * margin(leadById.get(inv.lead_id));
  }, 0);

  // Unpaid invoices are the closest money.
  const unpaid = i.invoices.filter(
    (v) => ["issued", "partially_paid", "overdue"].includes(v.status) && v.total > v.amount_paid,
  );
  const unpaidProfit = unpaid.map((v) => ({
    v,
    profit:
      toGoal(Number(v.total) - Number(v.amount_paid), v.currency) * margin(leadById.get(v.lead_id)),
  }));

  // Expected value only equal to the gap is a coin flip, so "on track" needs a cushion.
  const open = i.leads.filter((l) => !["won", "lost"].includes(l.stage));
  const weighted =
    open.reduce((a, l) => a + profitOf(l) * (STAGE_PROBABILITY[l.stage] ?? 0), 0) +
    unpaidProfit.reduce((a, u) => a + u.profit * 0.8, 0);
  const warmLeads = open.filter((l) => ["interested", "negotiating"].includes(l.stage));
  const warm =
    warmLeads.reduce((a, l) => a + profitOf(l), 0) + unpaidProfit.reduce((a, u) => a + u.profit, 0);

  const target = Number(i.goal.target);
  const gap = Math.max(0, target - realized);
  const msLeft = new Date(i.goal.deadline).getTime() - i.now.getTime();
  const hoursLeft = Math.max(0, Math.round(msLeft / 3_600_000));
  const daysLeft = Math.max(0, Math.round((msLeft / 86_400_000) * 10) / 10);

  // Best market: highest profit per typical deal.
  const deals = i.marketDeals
    .map((d) => ({ ...d, profitInGoal: toGoal(d.profit, d.currency) }))
    .filter((d) => d.profitInGoal > 0)
    .sort((a, b) => b.profitInGoal - a.profitInGoal);
  const best = deals[0]
    ? { ...deals[0], dealsNeeded: Math.ceil(gap / deals[0].profitInGoal) }
    : null;

  // Cold outreach maths from this business's own history, or cautious industry-style defaults.
  const fromHistory = i.history.contacted >= 20 && i.history.replied >= 5;
  const replyRate = fromHistory ? i.history.replied / i.history.contacted : 0.08;
  const closeRate = fromHistory ? Math.max(0.05, i.history.won / i.history.replied) : 0.2;
  const cold =
    best && gap > 0
      ? {
          replyRate,
          closeRate,
          contactsNeeded: Math.ceil(best.dealsNeeded / (replyRate * closeRate)),
          daysAtLimit: Math.ceil(
            best.dealsNeeded / (replyRate * closeRate) / Math.max(1, i.dailyOutreachLimit),
          ),
          fromHistory,
        }
      : null;

  const actions: GoalAction[] = [];
  for (const { v, profit } of unpaidProfit) {
    const l = leadById.get(v.lead_id);
    actions.push({
      key: `collect:${v.id}`,
      title: `Collect payment on ${v.number}${l ? ` from ${l.business_name}` : ""}`,
      detail: `${money(Number(v.total) - Number(v.amount_paid), v.currency)} outstanding. Send a friendly reminder with your payment details today.`,
      value: profit,
      priority: "high",
      who: "finance",
      leadId: v.lead_id,
    });
  }
  for (const l of open) {
    const p = profitOf(l);
    const price = l.recommended_price != null ? money(l.recommended_price, l.currency) : "a quote";
    if (l.stage === "negotiating")
      actions.push({
        key: `close:${l.id}`,
        title: `Close ${l.business_name}`,
        detail: `Call or message them today to agree scope and send the quote (${price}). Offer a 50% deposit to start this week.`,
        value: p * STAGE_PROBABILITY["negotiating"]!,
        priority: "high",
        who: "sales",
        leadId: l.id,
      });
    else if (l.stage === "interested")
      actions.push({
        key: `quote:${l.id}`,
        title: `Book a call with ${l.business_name} and send a quote`,
        detail: `They're interested. A short call today and a quote for ${price} moves this to a decision.`,
        value: p * STAGE_PROBABILITY["interested"]!,
        priority: "high",
        who: "sales",
        leadId: l.id,
      });
    else if (l.stage === "replied" || l.needs_human)
      actions.push({
        key: `reply:${l.id}`,
        title: `Reply to ${l.business_name}`,
        detail: l.needs_human
          ? "This conversation is waiting for a person. Answer it within the hour."
          : "They replied. Answer quickly; fast replies win deals.",
        value: p * STAGE_PROBABILITY["replied"]!,
        priority: "normal",
        who: "sales",
        leadId: l.id,
      });
  }
  if (i.pendingApprovals > 0)
    actions.push({
      key: "approvals",
      title: `Clear ${i.pendingApprovals} approval${i.pendingApprovals === 1 ? "" : "s"}`,
      detail: "Messages and quotes are waiting for you. Nothing goes out until you approve.",
      value: 0,
      priority: "high",
      who: "owner",
    });
  const avgDeal = best?.profitInGoal ?? 0;
  if (i.newEnquiries > 0)
    actions.push({
      key: "enquiries",
      title: `Answer ${i.newEnquiries} new website enquir${i.newEnquiries === 1 ? "y" : "ies"}`,
      detail: "These people asked you for a website. They are your warmest leads; reply today.",
      value: i.newEnquiries * avgDeal * 0.3,
      priority: "high",
      who: "sales",
    });
  if (gap > 0) {
    actions.push({
      key: "warm-network",
      title: "Message 10 people you already know who own a business",
      detail:
        "Past clients, friends, family, local shops. Offer a website delivered in 7 days with a 50% deposit. Warm contacts close in days; cold ones usually take weeks.",
      value: avgDeal * 0.25,
      priority: "high",
      who: "sales",
    });
    if (i.leads.some((l) => l.stage === "won"))
      actions.push({
        key: "upsell",
        title: "Offer a monthly maintenance plan to past clients",
        detail:
          "Recurring work from people who already trust you. Quick to agree, no new sales cycle.",
        value: avgDeal * 0.15,
        priority: "normal",
        who: "sales",
      });
    if (best)
      actions.push({
        key: `market:${best.country}`,
        title: `Focus new outreach on ${best.label}`,
        detail: `One ${best.service} there is about ${money(best.price, best.currency)} (≈${fmt(best.profitInGoal)} profit), so about ${best.dealsNeeded} deal${best.dealsNeeded === 1 ? "" : "s"} would close the gap.`,
        value: best.profitInGoal * 0.05,
        priority: "normal",
        who: "owner",
      });
  }
  actions.sort(
    (a, b) => Number(b.priority === "high") - Number(a.priority === "high") || b.value - a.value,
  );

  let feasibility: GoalPlan["feasibility"];
  let summary: string;
  if (realized >= target) {
    feasibility = "achieved";
    summary = `Goal reached: ${fmt(realized)} profit collected.`;
  } else if (msLeft <= 0) {
    feasibility = "ended";
    summary = `The deadline has passed with ${fmt(realized)} of ${fmt(target)} collected.`;
  } else if (weighted >= gap * ON_TRACK_CUSHION) {
    feasibility = "on_track";
    summary = `On track: ${fmt(realized)} collected and about ${fmt(weighted)} expected from your pipeline. Keep closing.`;
  } else if (realized + warm >= target) {
    feasibility = "stretch";
    summary = `Possible but tight: you need ${fmt(gap)} more in ${daysLeft} days. Your warm deals and unpaid invoices are worth up to ${fmt(warm)} if they all close, so focus on them first.`;
  } else {
    feasibility = "unlikely";
    summary = `Unlikely from the current pipeline: ${fmt(gap)} still needed in ${daysLeft} days and warm deals cover ${fmt(warm)}. New cold outreach rarely pays within a week, so the fastest route is people who already know you, open enquiries and deposits on deals you can close now.`;
  }

  return {
    target,
    currency: cur,
    realized: Math.round(realized),
    weighted: Math.round(weighted),
    warm: Math.round(warm),
    gap: Math.round(gap),
    progressPct: Math.min(100, Math.round((realized / target) * 100)),
    daysLeft,
    hoursLeft,
    feasibility,
    summary,
    bestMarket: best,
    cold,
    actions: actions.slice(0, 8),
  };
}

/** Next Monday at 17:00 South African time (15:00 UTC), used as the goal form default. */
export function nextMonday(now: Date): Date {
  const d = new Date(now);
  const add = (8 - d.getUTCDay()) % 7 || 7;
  d.setUTCDate(d.getUTCDate() + add);
  d.setUTCHours(15, 0, 0, 0); // 17:00 in South Africa
  return d;
}
