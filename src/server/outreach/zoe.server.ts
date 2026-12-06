/**
 * Z.O.E — Zonal Operations & Execution. The command centre's operations officer.
 *
 * Every instruction becomes an operation (zoe_operations) with an execution history
 * (zoe_events). Z.O.E answers with Claude, using the personal assistants' position-checked
 * tools plus her own intelligence tools below. She never contacts clients and never spends
 * money on her own: those actions (heldAction() in lib/outreach/zoe.ts) are held on the
 * operation until a person whose position allows them approves. Outbound messages still go
 * through the agents, queueOutbound() and the approval queue.
 *
 * Memory is real and persistent: lessons approved by a manager or the owner (zoe_memory) and
 * the person's recent operations are given to her with every instruction. Nothing is learned
 * without that approval.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { Json } from "@/integrations/supabase/types";
import { money } from "@/lib/outreach/markets";
import {
  classifyCommand,
  computeInsights,
  heldAction,
  ZOE_MODULES,
  type ZoeModule,
} from "@/lib/outreach/zoe";
import { TOOLS as ASSISTANT_TOOLS, type Person } from "./assistant.server";
import { logActivity, must, type Ctx } from "./ctx.server";
import { anthropicFor, logLlmUsage } from "./llm.server";
import { getSettings } from "./messaging.server";
import { agentPerformance, baseConverter, computeKpis } from "./metrics.server";
import { can, POSITION_INFO, teamDirectory, type Area } from "./team.server";

const MAX_OPERATIONS_PER_HOUR = 30;
const MAX_TOOL_ROUNDS = 8;
const PIPELINE = ["qualified", "contacted", "replied", "interested", "negotiating"];

type Tool = {
  area: Area;
  description: string;
  input: Record<string, unknown>;
  run: (ctx: Ctx, me: Person, args: Record<string, unknown>, opId: string) => Promise<unknown>;
};
type HeldAction = { tool: string; args: Record<string, unknown>; area: Area; label: string };

const num = (v: unknown, d: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) ? Number(v) : d));
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Learning metrics from the live CRM, messages, tasks and Z.O.E's own track record. */
export async function insights(ctx: Ctx) {
  const [leads, messages, tasks, operations, people] = await Promise.all([
    ctx.db.from("leads").select("id,source,stage,industry,country,last_contacted_at"),
    ctx.db
      .from("messages")
      .select("lead_id,direction,channel,kind,status,created_at")
      .order("created_at", { ascending: false })
      .limit(5000),
    ctx.db.from("tasks").select("assignee,status,completed_at"),
    ctx.db.from("zoe_operations").select("status"),
    teamDirectory(ctx),
  ]);
  return computeInsights({
    leads: must(leads, "leads"),
    messages: must(messages, "messages"),
    tasks: must(tasks, "tasks"),
    operations: must(operations, "operations"),
    people,
    now: ctx.now(),
  });
}

// ───────────────────────── Z.O.E's own tools ─────────────────────────

const ZOE_TOOLS: Record<string, Tool> = {
  rank_leads: {
    area: "read",
    description:
      "Rank leads by client potential (lead score 1–100, highest first) with the scoring reasons, website status, size estimate (an estimate, never revenue) and recommended price. Opted-out leads are excluded.",
    input: {
      type: "object",
      properties: {
        min_score: { type: "integer", minimum: 1, maximum: 100 },
        country: { type: "string", enum: ["ZA", "AE", "US"] },
        industry: { type: "string" },
        city: { type: "string" },
        website_status: { type: "string", enum: ["none", "outdated", "basic", "good", "unknown"] },
        limit: { type: "integer", minimum: 1, maximum: 30 },
      },
      additionalProperties: false,
    },
    run: async (ctx, _me, args) => {
      let q = ctx.db
        .from("leads")
        .select(
          "id,business_name,city,country,industry,stage,lead_score,score_reasons,size_estimate,website_status,recommended_price,currency,researched_at",
        )
        .eq("opted_out", false);
      const country = str(args["country"]);
      if (country) q = q.eq("country", country);
      const ws = str(args["website_status"]);
      if (ws) q = q.eq("website_status", ws);
      const rows = must(await q, "leads");
      const industry = str(args["industry"])?.toLowerCase();
      const city = str(args["city"])?.toLowerCase();
      const min = num(args["min_score"], 1, 1, 100);
      const ranked = rows
        .filter((l) => !industry || (l.industry ?? "").toLowerCase().includes(industry))
        .filter((l) => !city || (l.city ?? "").toLowerCase().includes(city))
        .filter((l) => (l.lead_score ?? 0) >= min || (min === 1 && l.lead_score == null))
        .sort((a, b) => (b.lead_score ?? -1) - (a.lead_score ?? -1));
      const unscored = ranked.filter((l) => l.lead_score == null).length;
      return {
        total_matching: ranked.length,
        not_yet_scored: unscored,
        leads: ranked.slice(0, num(args["limit"], 15, 1, 30)).map((l) => ({
          id: l.id,
          name: l.business_name,
          where: [l.city, l.country].filter(Boolean).join(", "),
          industry: l.industry,
          stage: l.stage,
          score: l.lead_score,
          reasons: l.score_reasons,
          website: l.website_status,
          size_estimate: l.size_estimate,
          price: l.recommended_price != null ? money(l.recommended_price, l.currency) : null,
          researched: !!l.researched_at,
        })),
      };
    },
  },
  followups_due: {
    area: "read",
    description:
      "Businesses that need a follow-up: scheduled follow-ups that are due, and contacted leads that haven't replied for 5+ days. Excludes opted-out leads.",
    input: { type: "object", properties: {}, additionalProperties: false },
    run: async (ctx) => {
      const now = ctx.now();
      const rows = must(
        await ctx.db
          .from("leads")
          .select(
            "id,business_name,stage,country,next_followup_at,last_contacted_at,last_inbound_at,followup_count,needs_human",
          )
          .eq("opted_out", false)
          .in("stage", PIPELINE),
        "leads",
      );
      const stale = new Date(now.getTime() - 5 * 86_400_000).toISOString();
      const due = rows
        .map((l) => {
          const scheduled = !!l.next_followup_at && l.next_followup_at <= now.toISOString();
          const silent =
            !!l.last_contacted_at &&
            l.last_contacted_at <= stale &&
            (!l.last_inbound_at || l.last_inbound_at < l.last_contacted_at);
          const reason = l.needs_human
            ? "waiting for a person to reply"
            : scheduled
              ? "scheduled follow-up is due"
              : silent
                ? "no reply for 5+ days"
                : null;
          return reason
            ? {
                id: l.id,
                name: l.business_name,
                stage: l.stage,
                country: l.country,
                reason,
                followups_sent: l.followup_count,
                last_contacted: l.last_contacted_at,
              }
            : null;
        })
        .filter(Boolean);
      return { count: due.length, leads: due };
    },
  },
  client_responses: {
    area: "read",
    description:
      "Recent inbound client messages (all channels) with the detected intent and sentiment, newest first, for summarising responses.",
    input: {
      type: "object",
      properties: { days: { type: "integer", minimum: 1, maximum: 60 } },
      additionalProperties: false,
    },
    run: async (ctx, _me, args) => {
      const since = new Date(
        ctx.now().getTime() - num(args["days"], 7, 1, 60) * 86_400_000,
      ).toISOString();
      const msgs = must(
        await ctx.db
          .from("messages")
          .select("lead_id,channel,body,intent,sentiment,created_at")
          .eq("direction", "inbound")
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(40),
        "messages",
      );
      const ids = [...new Set(msgs.map((m) => m.lead_id))];
      const leads = ids.length
        ? must(await ctx.db.from("leads").select("id,business_name,stage").in("id", ids), "leads")
        : [];
      return {
        count: msgs.length,
        responses: msgs.map((m) => {
          const l = leads.find((x) => x.id === m.lead_id);
          return {
            from: l?.business_name ?? "Unknown lead",
            lead_id: m.lead_id,
            stage: l?.stage,
            channel: m.channel,
            intent: m.intent,
            sentiment: m.sentiment,
            at: m.created_at,
            text: m.body.slice(0, 500),
          };
        }),
      };
    },
  },
  pipeline_breakdown: {
    area: "read",
    description:
      "Potential client value: open deals by stage with estimated value and expected profit in each deal's own currency, the total converted to the base currency, and the ten most valuable deals.",
    input: { type: "object", properties: {}, additionalProperties: false },
    run: async (ctx) => {
      const { base, toBase } = await baseConverter(ctx);
      const rows = must(
        await ctx.db
          .from("leads")
          .select("id,business_name,stage,estimated_value,expected_profit,currency,country")
          .in("stage", PIPELINE),
        "leads",
      );
      const stages = PIPELINE.map((s) => {
        const r = rows.filter((l) => l.stage === s);
        return {
          stage: s,
          deals: r.length,
          value_base: money(
            r.reduce((a, l) => a + toBase(l.estimated_value, l.currency), 0),
            base,
          ),
        };
      });
      const valued = rows.filter((l) => l.estimated_value != null);
      return {
        total_value: money(
          rows.reduce((a, l) => a + toBase(l.estimated_value, l.currency), 0),
          base,
        ),
        deals_without_a_value: rows.length - valued.length,
        by_stage: stages,
        top_deals: valued
          .sort(
            (a, b) => toBase(b.estimated_value, b.currency) - toBase(a.estimated_value, a.currency),
          )
          .slice(0, 10)
          .map((l) => ({
            id: l.id,
            name: l.business_name,
            stage: l.stage,
            value: money(Number(l.estimated_value), l.currency),
            expected_profit:
              l.expected_profit != null ? money(Number(l.expected_profit), l.currency) : null,
          })),
      };
    },
  },
  performance_report: {
    area: "read",
    description:
      "Performance report data: KPIs, each agent's results over the last 7 days, outreach reply rates by channel and message type, lead sources that convert, team task completion and Z.O.E's own completed/failed operations.",
    input: { type: "object", properties: {}, additionalProperties: false },
    run: async (ctx) => {
      const [k, agents, ins] = await Promise.all([
        computeKpis(ctx),
        agentPerformance(ctx),
        insights(ctx),
      ]);
      const m = (n: number) => money(n, k.currency);
      return {
        kpis: {
          ...k,
          pipelineValue: m(k.pipelineValue),
          revenueWon: m(k.revenueWon),
          revenueCollected: m(k.revenueCollected),
          outstanding: m(k.outstanding),
        },
        agents_last_7_days: agents,
        learning: ins,
      };
    },
  },
  propose_memory: {
    area: "read",
    description:
      "Propose a lesson for Z.O.E's long-term memory, grounded in data you just looked at (e.g. 'Plumbers in Pretoria reply most to short emails'). It is only used after a manager or the owner approves it.",
    input: {
      type: "object",
      properties: {
        category: {
          type: "string",
          enum: [
            "lead_source",
            "outreach",
            "communication",
            "conversion",
            "team",
            "business",
            "preference",
          ],
        },
        content: { type: "string", description: "One sentence, max 300 characters" },
      },
      required: ["category", "content"],
      additionalProperties: false,
    },
    run: async (ctx, me, args, opId) => {
      const content = str(args["content"])?.slice(0, 300);
      if (!content || content.length < 3) return "A lesson needs some content";
      must(
        await ctx.db.from("zoe_memory").insert({
          category: String(args["category"]),
          content,
          status: "proposed",
          proposed_by: "ZOE",
          created_by: me.id,
          operation_id: opId,
        }),
        "save lesson",
      );
      return "Saved as a proposal. It will only be used once a manager or the owner approves it.";
    },
  },
};

const TOOLS: Record<string, Tool> = {
  ...(ASSISTANT_TOOLS as unknown as Record<string, Tool>),
  ...ZOE_TOOLS,
};

const AGENT_FOR: Record<string, string> = {
  research: "ZOE research",
  price: "JONES",
  first_touch: "AXL",
  quote: "JONES",
};

/** A readable line for the execution history. */
function describeTool(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case "get_overview":
      return "Reading today's numbers, goal and open tasks";
    case "get_goal_plan":
      return "Checking the profit goal plan";
    case "list_leads":
      return "Reading leads from the CRM";
    case "get_lead":
      return "Opening a lead's full record";
    case "list_tasks":
      return "Reading the task list";
    case "create_task":
      return `Creating task "${String(args["title"] ?? "").slice(0, 80)}"${args["assignee"] ? ` for ${String(args["assignee"])}` : ""}`;
    case "update_task":
      return `Marking a task ${String(args["status"] ?? "")}`;
    case "add_lead":
      return `Adding ${String(args["business_name"] ?? "a business")} to the CRM`;
    case "run_agent":
      return `Asking ${AGENT_FOR[String(args["action"])] ?? "an agent"} to ${String(args["action"] ?? "work").replace("_", " ")} a lead`;
    case "find_new_leads":
      return `Searching for "${String(args["query"] ?? "")}"`;
    case "rank_leads":
      return "Ranking leads by client potential";
    case "followups_due":
      return "Finding businesses that need a follow-up";
    case "client_responses":
      return "Reading recent client responses";
    case "pipeline_breakdown":
      return "Valuing the open pipeline";
    case "performance_report":
      return "Compiling performance data";
    case "propose_memory":
      return "Proposing a lesson for memory (needs approval)";
    default:
      return `Running ${name}`;
  }
}

async function event(ctx: Ctx, operationId: string, kind: string, text: string) {
  const r = await ctx.db
    .from("zoe_events")
    .insert({ operation_id: operationId, kind, text: text.slice(0, 1000) || kind });
  if (r.error) console.error(`[zoe] event: ${r.error.message}`);
}

async function finish(
  ctx: Ctx,
  operationId: string,
  patch: {
    status: "queued" | "completed" | "failed" | "cancelled";
    result?: string | null;
    error?: string | null;
    tools?: string[];
    pending?: HeldAction[];
  },
) {
  const done = patch.status !== "queued";
  must(
    await ctx.db
      .from("zoe_operations")
      .update({
        status: patch.status,
        ...(patch.result !== undefined ? { result: patch.result?.slice(0, 20_000) ?? null } : {}),
        ...(patch.error !== undefined ? { error: patch.error?.slice(0, 2000) ?? null } : {}),
        ...(patch.tools ? { tools_used: [...new Set(patch.tools)] } : {}),
        ...(patch.pending
          ? {
              pending_actions: patch.pending as unknown as Json,
              needs_approval: patch.pending.length > 0,
            }
          : {}),
        completed_at: done ? ctx.now().toISOString() : null,
      })
      .eq("id", operationId),
    "update operation",
  );
}

// ───────────────────────── prompt & memory ─────────────────────────

async function memoryContext(ctx: Ctx, me: Person) {
  const [lessons, recent] = await Promise.all([
    ctx.db
      .from("zoe_memory")
      .select("category,content")
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(30),
    ctx.db
      .from("zoe_operations")
      .select("command,status,result,error,created_at")
      .eq("created_by", me.id)
      .in("status", ["completed", "failed", "queued"])
      .order("created_at", { ascending: false })
      .limit(7),
  ]);
  return { lessons: must(lessons, "memory"), recent: must(recent, "recent operations") };
}

function systemPrompt(
  me: Person,
  module: ZoeModule,
  today: string,
  mem: Awaited<ReturnType<typeof memoryContext>>,
): string {
  const lessons = mem.lessons.length
    ? mem.lessons.map((l) => `- [${l.category}] ${l.content}`).join("\n")
    : "- None approved yet.";
  const recent = mem.recent.length
    ? mem.recent
        .map(
          (o) =>
            `- ${o.created_at.slice(0, 10)} "${o.command.slice(0, 160)}" → ${o.status}: ${(o.result ?? o.error ?? "").replace(/\s+/g, " ").slice(0, 240)}`,
        )
        .join("\n") || "- None."
    : "- None.";
  return `You are Z.O.E (Zonal Operations & Execution), WisdomCorp's AI operations officer. WisdomCorp is a web development agency in South Africa selling websites to businesses in South Africa, the UAE and the USA. You work for the whole team and coordinate the agents DOOM (planning), ZOE research (discovery and scoring), AXL (outreach), JJ (replies) and JONES (pricing, quotes, invoices).

You are talking to ${me.name} (${POSITION_INFO[me.position].label}). Their position allows: ${POSITION_INFO[me.position].can}.
This instruction was routed to ${ZOE_MODULES[module].name}: ${ZOE_MODULES[module].description}

Voice: a highly capable, confident operations officer. Direct and analytical. Lead with the outcome in one sentence, then short bullet points with the specifics, then one line starting "Next:" with your recommended action. No filler, no tables, no emoji. Replies are read on phones and may be read aloud.

Rules you never break:
- Use the tools to look things up. Only state leads, clients, numbers and results that come from tool results in this conversation. Never invent businesses, contacts, statistics or outcomes.
- Never say something was done unless a tool result confirms it. If a tool failed, say what failed and why.
- Some actions are held for approval instead of running: searching Google Places (it costs money), asking AXL to draft a first message, asking JONES for a quote. When a tool result says "HELD FOR APPROVAL", tell the person it has NOT run yet and that they can approve it on the task card.
- You never message clients yourself. For drafts the person asked to see (an email, a WhatsApp message, a reply, a proposal), write the draft in your answer, clearly labelled "Draft — not sent". Use only WisdomCorp's real services and prices from the tools, never guarantees or invented testimonials.
- Size estimates are estimates (from review counts or similar), never revenue figures.
- Quote money in each client's own currency.
- If the instruction is missing something you need (which company, which lead), ask one precise question instead of guessing.
- When the data shows a clear, repeatable pattern, you may propose one lesson with propose_memory. It is only used after approval.

Approved lessons (from memory, approved by a manager or the owner):
${lessons}

${me.name}'s recent operations with you:
${recent}

Today is ${today}.`;
}

// ───────────────────────── operations ─────────────────────────

export async function personFor(ctx: Ctx, userId: string, position: Person["position"]) {
  const team = await teamDirectory(ctx);
  return { id: userId, position, name: team.find((p) => p.userId === userId)?.name ?? "you" };
}

/** Records the instruction as a queued operation. */
export async function createOperation(ctx: Ctx, me: Person, command: string) {
  const text = command.trim().slice(0, 4000);
  if (!text) throw new Error("Give Z.O.E an instruction");
  const hourAgo = new Date(ctx.now().getTime() - 3_600_000).toISOString();
  const recent = await ctx.db
    .from("zoe_operations")
    .select("id", { count: "exact", head: true })
    .eq("created_by", me.id)
    .gte("created_at", hourAgo);
  if ((recent.count ?? 0) >= MAX_OPERATIONS_PER_HOUR)
    throw new Error(
      `You've reached the limit of ${MAX_OPERATIONS_PER_HOUR} instructions an hour. Try again later.`,
    );
  const c = classifyCommand(text);
  const op = must(
    await ctx.db
      .from("zoe_operations")
      .insert({
        title: c.title,
        command: text,
        module: c.module,
        priority: c.priority,
        status: "queued",
        assigned_to: "ZOE",
        created_by: me.id,
      })
      .select("id,module")
      .single(),
    "create operation",
  );
  await event(
    ctx,
    op.id,
    "created",
    `Instruction from ${me.name}, routed to ${ZOE_MODULES[c.module].name}`,
  );
  return { id: op.id as string, module: c.module };
}

/** Runs an operation with Claude and the tools. Always leaves it completed, failed or held. */
export async function executeOperation(
  ctx: Ctx,
  me: Person,
  operationId: string,
): Promise<{ status: string; reply: string }> {
  const op = must(
    await ctx.db.from("zoe_operations").select("*").eq("id", operationId).single(),
    "operation",
  );
  if (op.created_by !== me.id) throw new Error("That operation belongs to someone else");
  if (op.status !== "queued" || op.needs_approval)
    throw new Error(`This operation is already ${op.status}`);
  must(
    await ctx.db
      .from("zoe_operations")
      .update({ status: "active", started_at: ctx.now().toISOString() })
      .eq("id", operationId),
    "start operation",
  );
  await event(ctx, operationId, "started", "Z.O.E started work");

  const settings = await getSettings(ctx);
  const ai = anthropicFor(ctx, settings.ai_model);
  if (!ai) {
    const error =
      "The AI isn't connected: the owner needs to add the Claude API key (ANTHROPIC_API_KEY) to the app's secrets. Nothing was executed.";
    await event(ctx, operationId, "failed", error);
    await finish(ctx, operationId, { status: "failed", error, result: null });
    return { status: "failed", reply: error };
  }

  const allowed: string[] = [];
  for (const [n, t] of Object.entries(TOOLS)) if (await can(ctx, me.id, t.area)) allowed.push(n);
  const tools = allowed.map((n) => ({
    name: n,
    description: TOOLS[n]!.description,
    input_schema: TOOLS[n]!.input as Anthropic.Beta.BetaTool.InputSchema,
  }));
  const today = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: settings.timezone,
  }).format(ctx.now());
  const system = systemPrompt(me, op.module as ZoeModule, today, await memoryContext(ctx, me));
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: op.command }];
  const used: string[] = [];
  const held: HeldAction[] = [];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    let res: Anthropic.Beta.BetaMessage;
    try {
      res = await ai.client.beta.messages.create({
        model: ai.model,
        max_tokens: 6000,
        system,
        messages,
        tools,
        thinking: { type: "adaptive" },
        output_config: { effort: "medium" },
        ...(ai.fallback
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await logLlmUsage(ctx, ai.model, "ZOE", "command", null, msg);
      const error = `Z.O.E couldn't reach the AI service: ${msg}`;
      await event(ctx, operationId, "failed", error);
      await finish(ctx, operationId, { status: "failed", error, tools: used, pending: [] });
      return { status: "failed", reply: error };
    }
    await logLlmUsage(ctx, ai.model, "ZOE", "command", res.usage);
    if (res.stop_reason !== "tool_use") {
      const text = res.content
        .flatMap((b) => (b.type === "text" ? [b.text] : []))
        .join("\n")
        .trim();
      if (res.stop_reason === "refusal" || !text) {
        const error =
          res.stop_reason === "refusal"
            ? "Z.O.E declined this instruction."
            : "Z.O.E returned an empty answer.";
        await event(ctx, operationId, "failed", error);
        await finish(ctx, operationId, { status: "failed", error, tools: used, pending: [] });
        return { status: "failed", reply: error };
      }
      if (held.length) {
        await event(
          ctx,
          operationId,
          "held",
          `Waiting for approval: ${held.map((h) => h.label).join("; ")}`,
        );
        await finish(ctx, operationId, {
          status: "queued",
          result: text,
          tools: used,
          pending: held,
        });
        return { status: "queued", reply: text };
      }
      await event(ctx, operationId, "completed", "Operation completed");
      await finish(ctx, operationId, {
        status: "completed",
        result: text,
        tools: used,
        pending: [],
      });
      await logActivity(ctx, "ZOE", "command_completed", `${me.name}: ${op.title}`);
      return { status: "completed", reply: text };
    }
    messages.push({ role: "assistant", content: res.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const b of res.content) {
      if (b.type !== "tool_use") continue;
      const args = (b.input ?? {}) as Record<string, unknown>;
      const tool = TOOLS[b.name];
      let out: unknown;
      let isError = false;
      const hold = heldAction(b.name, args);
      try {
        if (!tool || !allowed.includes(b.name)) throw new Error("Not allowed for this position");
        if (!(await can(ctx, me.id, tool.area))) throw new Error("Not allowed for this position");
        if (hold) {
          held.push({ tool: b.name, args, area: hold.area, label: hold.label });
          await event(ctx, operationId, "held", `Held for approval: ${hold.label}`);
          out = `HELD FOR APPROVAL — not run. ${hold.label}. It runs only if ${me.name} (or someone allowed to) approves it on the task card.`;
        } else {
          await event(ctx, operationId, "tool", describeTool(b.name, args));
          used.push(b.name);
          out = await tool.run(ctx, me, args, operationId);
        }
      } catch (e) {
        isError = true;
        out = e instanceof Error ? e.message : String(e);
        await event(
          ctx,
          operationId,
          "tool_error",
          `${describeTool(b.name, args)} failed: ${String(out)}`,
        );
      }
      results.push({
        type: "tool_result",
        tool_use_id: b.id,
        content: typeof out === "string" ? out : JSON.stringify(out).slice(0, 15_000),
        ...(isError ? { is_error: true } : {}),
      });
    }
    messages.push({ role: "user", content: results });
  }
  const error = "This took too many steps. Break the instruction into smaller ones.";
  await event(ctx, operationId, "failed", error);
  await finish(ctx, operationId, { status: "failed", error, tools: used, pending: [] });
  return { status: "failed", reply: error };
}

async function loadForDecision(ctx: Ctx, me: Person, operationId: string) {
  const op = must(
    await ctx.db.from("zoe_operations").select("*").eq("id", operationId).single(),
    "operation",
  );
  if (op.created_by !== me.id && !(await can(ctx, me.id, "approve")))
    throw new Error(
      "Only the person who gave the instruction, a manager or the owner can decide this",
    );
  if (op.status !== "queued" || !op.needs_approval)
    throw new Error("This operation has nothing waiting for approval");
  return op;
}

/** Runs the actions Z.O.E held for approval, after re-checking the approver's position. */
export async function approveOperation(ctx: Ctx, me: Person, operationId: string) {
  const op = await loadForDecision(ctx, me, operationId);
  const actions = (Array.isArray(op.pending_actions)
    ? op.pending_actions
    : []) as unknown as HeldAction[];
  for (const a of actions)
    if (!(await can(ctx, me.id, a.area)))
      throw new Error(`Your position can't approve: ${a.label}`);
  must(
    await ctx.db
      .from("zoe_operations")
      .update({
        status: "active",
        decided_by: me.id,
        decided_at: ctx.now().toISOString(),
        started_at: op.started_at ?? ctx.now().toISOString(),
      })
      .eq("id", operationId),
    "approve operation",
  );
  await event(ctx, operationId, "approved", `Approved by ${me.name}`);
  const lines: string[] = [];
  let failures = 0;
  for (const a of actions) {
    const tool = TOOLS[a.tool];
    try {
      if (!tool) throw new Error(`Unknown action ${a.tool}`);
      await event(ctx, operationId, "tool", describeTool(a.tool, a.args));
      const out = await tool.run(ctx, me, a.args, operationId);
      const text = typeof out === "string" ? out : JSON.stringify(out);
      lines.push(`• ${a.label}: ${text}`);
      await event(ctx, operationId, "note", text);
    } catch (e) {
      failures++;
      const msg = e instanceof Error ? e.message : String(e);
      lines.push(`• ${a.label}: FAILED — ${msg}`);
      await event(ctx, operationId, "tool_error", `${a.label} failed: ${msg}`);
    }
  }
  const result = `${op.result ?? ""}\n\nApproved by ${me.name}:\n${lines.join("\n")}`.trim();
  const status = failures === actions.length && actions.length > 0 ? "failed" : "completed";
  await event(
    ctx,
    operationId,
    status,
    status === "completed"
      ? failures
        ? `Completed with ${failures} failed action${failures > 1 ? "s" : ""}`
        : "Approved actions completed"
      : "Every approved action failed",
  );
  await finish(ctx, operationId, {
    status,
    result,
    error: failures ? `${failures} of ${actions.length} approved action(s) failed` : null,
    tools: [...op.tools_used, ...actions.map((a) => a.tool)],
    pending: [],
  });
  await logActivity(ctx, "ZOE", "command_approved", `${me.name} approved: ${op.title}`, {
    level: failures ? "warn" : "info",
  });
  return status === "completed" ? "Approved and run" : "Approved, but the actions failed";
}

export async function rejectOperation(ctx: Ctx, me: Person, operationId: string) {
  await loadForDecision(ctx, me, operationId);
  must(
    await ctx.db
      .from("zoe_operations")
      .update({ decided_by: me.id, decided_at: ctx.now().toISOString() })
      .eq("id", operationId),
    "reject operation",
  );
  await event(
    ctx,
    operationId,
    "rejected",
    `Declined by ${me.name}. The held actions did not run.`,
  );
  await finish(ctx, operationId, { status: "cancelled", pending: [] });
  return "Declined. Nothing was run.";
}

const FEEDBACK_CATEGORY: Record<string, string> = {
  business: "business",
  leads: "lead_source",
  communication: "communication",
  workflow: "team",
  financial: "conversion",
  strategic: "business",
};

/**
 * Feedback on an answer. A note becomes a lesson: approved at once when it comes from a manager
 * or the owner, otherwise proposed for them to approve.
 */
export async function giveFeedback(
  ctx: Ctx,
  me: Person,
  i: { operationId: string; helpful: boolean; note?: string },
) {
  const op = must(
    await ctx.db
      .from("zoe_operations")
      .select("id,created_by,module")
      .eq("id", i.operationId)
      .single(),
    "operation",
  );
  if (op.created_by !== me.id && !(await can(ctx, me.id, "approve")))
    throw new Error("You can only rate your own operations");
  must(
    await ctx.db
      .from("zoe_operations")
      .update({ feedback: i.helpful ? "helpful" : "not_helpful" })
      .eq("id", op.id),
    "save feedback",
  );
  const note = i.note?.trim().slice(0, 300);
  if (!note) return "Thanks, feedback saved";
  const approver = await can(ctx, me.id, "approve");
  must(
    await ctx.db.from("zoe_memory").insert({
      category: FEEDBACK_CATEGORY[op.module] ?? "business",
      content: note,
      status: approver ? "approved" : "proposed",
      proposed_by: "person",
      created_by: me.id,
      operation_id: op.id,
      ...(approver ? { decided_by: me.id, decided_at: ctx.now().toISOString() } : {}),
    }),
    "save lesson",
  );
  return approver
    ? "Saved. Z.O.E will use this lesson from now on."
    : "Saved as a proposal. A manager or the owner approves it before Z.O.E uses it.";
}

export async function addMemory(ctx: Ctx, me: Person, i: { category: string; content: string }) {
  const approver = await can(ctx, me.id, "approve");
  must(
    await ctx.db.from("zoe_memory").insert({
      category: i.category,
      content: i.content.trim().slice(0, 600),
      status: approver ? "approved" : "proposed",
      proposed_by: "person",
      created_by: me.id,
      ...(approver ? { decided_by: me.id, decided_at: ctx.now().toISOString() } : {}),
    }),
    "save lesson",
  );
  return approver ? "Lesson saved and active" : "Lesson proposed for approval";
}

/** Managers and the owner approve or reject lessons, or retire approved ones. */
export async function decideMemory(
  ctx: Ctx,
  me: Person,
  i: { id: string; decision: "approve" | "reject" },
) {
  must(
    await ctx.db
      .from("zoe_memory")
      .update({
        status: i.decision === "approve" ? "approved" : "rejected",
        decided_by: me.id,
        decided_at: ctx.now().toISOString(),
      })
      .eq("id", i.id),
    "decide lesson",
  );
  return i.decision === "approve" ? "Lesson approved" : "Lesson removed from memory";
}

/** Dashboard figures for the command centre, all from live data. */
export async function overview(ctx: Ctx) {
  const weekAgo = new Date(ctx.now().getTime() - 7 * 86_400_000).toISOString();
  const [kpis, ins, people, researched, researchedWeek] = await Promise.all([
    computeKpis(ctx),
    insights(ctx),
    teamDirectory(ctx),
    ctx.db
      .from("leads")
      .select("id", { count: "exact", head: true })
      .not("researched_at", "is", null),
    ctx.db.from("leads").select("id", { count: "exact", head: true }).gte("researched_at", weekAgo),
  ]);
  return {
    kpis,
    leadsResearched: researched.count ?? 0,
    leadsResearchedWeek: researchedWeek.count ?? 0,
    insights: ins,
    people: people.map((p) => ({ userId: p.userId, name: p.name })),
    connections: {
      ai: !!ctx.env["ANTHROPIC_API_KEY"],
      places: !!ctx.env["GOOGLE_PLACES_API_KEY"],
      gmail: !!ctx.env["GMAIL_REFRESH_TOKEN"],
    },
  };
}
