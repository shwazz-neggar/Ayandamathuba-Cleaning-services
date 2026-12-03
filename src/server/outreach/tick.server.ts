/**
 * The scheduler. A cron call to /api/cron/tick runs `runTick`, which lets DOOM plan the next
 * batch of work and then drains the job queue within a time budget (Workers have no
 * long-running processes, so all background work flows through the `jobs` table).
 */
import { z } from "zod";
import { AGENTS } from "@/lib/outreach/types";
import {
  axlFirstTouch,
  axlFollowup,
  doomPlan,
  jjHandleInbound,
  jonesPrice,
  pollEmail,
  zoeDiscover,
  zoeResearch,
} from "./agents.server";
import { channelConfig, sendViaChannel } from "./channels.server";
import { logActivity, must, notify, type Ctx } from "./ctx.server";
import { money } from "@/lib/outreach/markets";
import { getLlm } from "./llm.server";
import { getSettings, sendMessage } from "./messaging.server";
import { agentPerformance, computeKpis } from "./metrics.server";
import { enqueue, runJobs, type JobHandler } from "./queue.server";

const str = (p: Record<string, unknown>, k: string): string => {
  const v = p[k];
  if (typeof v !== "string" || !v) throw new Error(`Job payload missing ${k}`);
  return v;
};

export async function doomDailyReport(ctx: Ctx): Promise<string> {
  const k = await computeKpis(ctx);
  const body = [
    `New leads today: ${k.leadsFoundToday} (total ${k.leadsTotal})`,
    `Messages sent today: ${k.messagesSentToday}`,
    `Pipeline: ${k.qualified} qualified · ${k.contacted} contacted · ${k.replied + k.interested} replied/interested · ${k.negotiating} negotiating · ${k.won} won`,
    `Reply rate ${k.replyRate}% · conversion ${k.conversionRate}%`,
    `Pipeline value ${money(k.pipelineValue, k.currency)} (estimates) · invoiced ${money(k.revenueWon, k.currency)} · collected ${money(k.revenueCollected, k.currency)}`,
    `Waiting for your approval: ${k.pendingApprovals}`,
    `AI usage this month: $${k.aiCostMonthUsd}`,
    k.failedJobs ? `⚠ ${k.failedJobs} jobs failed permanently — see Agents → Jobs` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const today = ctx.now().toISOString().slice(0, 10);
  await notify(ctx, {
    kind: "daily_report",
    title: `DOOM daily report — ${today}`,
    body,
    priority: "low",
    dedupeKey: `report:${today}`,
  });
  await logActivity(
    ctx,
    "DOOM",
    "daily_report",
    `Daily report: ${k.leadsFoundToday} new leads, ${k.messagesSentToday} sent, ${k.pendingApprovals} awaiting approval`,
  );
  return "reported";
}

const ProposalSchema = z.object({
  proposals: z.array(
    z.object({
      agent: z.enum(AGENTS),
      title: z.string(),
      guidance: z.string(),
      rationale: z.string(),
    }),
  ),
});

/**
 * Weekly self-review. Agents may only PROPOSE strategy guidance; the owner activates it.
 * Safety rules live in code (policy.ts, HARD_RULES) and are not editable by any proposal.
 */
export async function doomReview(ctx: Ctx): Promise<string> {
  const s = await getSettings(ctx);
  const perf = await agentPerformance(ctx);
  const k = await computeKpis(ctx);
  const open = must(
    await ctx.db.from("agent_strategies").select("agent").eq("status", "proposed"),
    "open proposals",
  );
  const proposals: {
    agent: (typeof AGENTS)[number];
    title: string;
    guidance: string;
    rationale: string;
  }[] = [];
  const llm = getLlm(ctx, s.ai_model);
  if (llm) {
    const r = await llm.json({
      agent: "DOOM",
      operation: "weekly_review",
      system:
        "You are DOOM, WisdomCorp's operations lead. Review agent performance and propose at most 3 concrete strategy changes (targeting, message angle, timing, pricing emphasis). You may NOT propose changes to safety rules, approval requirements, opt-out handling, discount limits or compliance — those are fixed. Base every proposal on the numbers given; if the data is too thin, return an empty list.",
      messages: [
        {
          role: "user",
          content: `Last 7 days:\n${perf.map((p) => `${p.agent}: ${p.metric}; ${p.detail}; ${p.errors7d} errors`).join("\n")}\nOverall: reply rate ${k.replyRate}%, conversion ${k.conversionRate}%, ${k.leadsTotal} leads.\nCurrent targeting: industries ${s.industries.join(", ") || "any"}; cities ${s.target_cities.join(", ") || "any"}; min score ${s.min_lead_score}.`,
        },
      ],
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["proposals"],
        properties: {
          proposals: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["agent", "title", "guidance", "rationale"],
              properties: {
                agent: { type: "string", enum: [...AGENTS] },
                title: { type: "string" },
                guidance: { type: "string" },
                rationale: { type: "string" },
              },
            },
          },
        },
      },
      parse: ProposalSchema,
      effort: "medium",
    });
    if (r) proposals.push(...r.proposals.slice(0, 3));
  } else {
    // Deterministic heuristics when no AI key is configured.
    const axl = perf.find((p) => p.agent === "AXL")!;
    const firstTouches = Number(axl.metric.split(" ")[0]);
    if (firstTouches >= 20 && k.replyRate < 5)
      proposals.push({
        agent: "AXL",
        title: "Shorter, more specific first messages",
        guidance:
          "Keep first messages under 80 words and lead with one concrete observation about the prospect's current website or online presence.",
        rationale: `Reply rate is ${k.replyRate}% after ${firstTouches} first touches this week.`,
      });
    if (k.leadsTotal >= 30 && k.qualified + k.contacted < k.leadsTotal * 0.1)
      proposals.push({
        agent: "ZOE",
        title: "Broaden targeting",
        guidance:
          "Prefer businesses with no website or an outdated one, and add one adjacent industry to the search rotation.",
        rationale: "Fewer than 10% of discovered leads are qualifying.",
      });
  }
  let added = 0;
  for (const p of proposals) {
    if (open.some((o) => o.agent === p.agent)) continue; // one open proposal per agent
    const { error } = await ctx.db.from("agent_strategies").insert({
      agent: p.agent,
      title: p.title.slice(0, 200),
      guidance: p.guidance.slice(0, 4000),
      rationale: p.rationale.slice(0, 2000),
      status: "proposed",
      proposed_by: "DOOM",
    });
    if (!error) added++;
  }
  if (added)
    await notify(ctx, {
      kind: "approval_needed",
      title: `DOOM proposed ${added} strategy change${added > 1 ? "s" : ""}`,
      body: "Review them under Agents. Nothing changes until you approve.",
      priority: "normal",
    });
  await logActivity(
    ctx,
    "DOOM",
    "weekly_review",
    `Weekly review complete: ${added} strategy proposals`,
  );
  return `${added} proposals`;
}

/** Emails high-priority notifications to the owner when Gmail is connected. */
export async function emailOwnerAlerts(ctx: Ctx): Promise<string> {
  const s = await getSettings(ctx);
  if (!s.owner_email || !channelConfig(ctx.env)["email"]) return "owner email not configured";
  const pending = must(
    await ctx.db
      .from("notifications")
      .select("id,title,body,created_at")
      .eq("priority", "high")
      .is("emailed_at", null)
      .order("created_at", { ascending: true })
      .limit(10),
    "alerts",
  );
  if (!pending.length) return "nothing to send";
  const body = pending
    .map((n) => `• ${n.title}${n.body ? `\n  ${n.body.replace(/\n/g, "\n  ")}` : ""}`)
    .join("\n\n");
  await sendViaChannel(
    ctx,
    "email",
    {
      to: s.owner_email,
      subject: `WisdomCorp: ${pending.length} item${pending.length > 1 ? "s" : ""} need${pending.length > 1 ? "" : "s"} your attention`,
      body: `${body}\n\nOpen the Command Centre: ${s.website_url ?? ""}/admin`,
      threadId: null,
      inReplyTo: null,
      freeform: true,
    },
    "WisdomCorp Agents",
  );
  must(
    await ctx.db
      .from("notifications")
      .update({ emailed_at: ctx.now().toISOString() })
      .in(
        "id",
        pending.map((n) => n.id),
      ),
    "mark emailed",
  );
  return `emailed ${pending.length}`;
}

export const HANDLERS: Record<string, JobHandler> = {
  poll_email: (ctx) => pollEmail(ctx),
  doom_plan: (ctx) => doomPlan(ctx),
  zoe_discover: (ctx, p) =>
    zoeDiscover(ctx, {
      ...(typeof p["query"] === "string" ? { query: p["query"] } : {}),
      ...(typeof p["limit"] === "number" ? { limit: p["limit"] } : {}),
    }),
  zoe_research: (ctx, p) => zoeResearch(ctx, { leadId: str(p, "leadId") }),
  jones_price: (ctx, p) => jonesPrice(ctx, { leadId: str(p, "leadId") }),
  axl_first_touch: (ctx, p) => axlFirstTouch(ctx, { leadId: str(p, "leadId") }),
  axl_followup: (ctx, p) => axlFollowup(ctx, { leadId: str(p, "leadId") }),
  send_message: (ctx, p) => sendMessage(ctx, str(p, "messageId")),
  jj_handle_inbound: (ctx, p) => jjHandleInbound(ctx, { messageId: str(p, "messageId") }),
  doom_daily_report: (ctx) => doomDailyReport(ctx),
  doom_review: (ctx) => doomReview(ctx),
  notify_email: (ctx) => emailOwnerAlerts(ctx),
};

export async function runTick(
  ctx: Ctx,
  opts: { budgetMs?: number; maxJobs?: number } = {},
): Promise<{ ran: number; failed: number }> {
  const now = ctx.now();
  const iso = now.toISOString();
  const bucket = (min: number) =>
    `${iso.slice(0, 11)}${Math.floor((now.getUTCHours() * 60 + now.getUTCMinutes()) / min)}`;
  await enqueue(ctx, "doom_plan", {}, { dedupeKey: `plan:${bucket(15)}`, maxAttempts: 1 });
  await enqueue(ctx, "poll_email", {}, { dedupeKey: `poll:${bucket(5)}`, maxAttempts: 1 });
  await enqueue(ctx, "notify_email", {}, { dedupeKey: `alerts:${bucket(10)}`, maxAttempts: 2 });
  return runJobs(ctx, HANDLERS, {
    maxJobs: opts.maxJobs ?? 25,
    budgetMs: opts.budgetMs ?? 20_000,
    onError: async (type, err, dead) => {
      const agent = type.startsWith("zoe")
        ? "ZOE"
        : type.startsWith("axl")
          ? "AXL"
          : type.startsWith("jj")
            ? "JJ"
            : type.startsWith("jones")
              ? "JONES"
              : type === "send_message"
                ? "AXL"
                : "DOOM";
      await logActivity(
        ctx,
        agent,
        "job_error",
        `${type} ${dead ? "failed permanently" : "will retry"}: ${err}`,
        { level: "error" },
      );
      if (dead)
        await notify(ctx, {
          kind: "agent_error",
          title: `${agent} job failed: ${type}`,
          body: err,
          priority: "high",
          dedupeKey: `dead:${type}:${iso.slice(0, 13)}`,
        });
    },
  });
}
