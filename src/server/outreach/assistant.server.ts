/**
 * Personal AI assistants. Every team member names their own assistant, which can look things
 * up, plan, create tasks and ask the five agents to work on a lead. It never contacts clients
 * itself: outreach still goes through the agents, queueOutbound() and the approval rules.
 * Each tool re-checks the person's position, so an assistant can't do more than its person.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { money } from "@/lib/outreach/markets";
import { leadDedupeKey, normalizeEmail } from "@/lib/outreach/normalize";
import { STAGES } from "@/lib/outreach/types";
import { runAgent } from "./admin.server";
import { logActivity, must, type Ctx } from "./ctx.server";
import { goalView } from "./goal.server";
import { anthropicFor, logLlmUsage } from "./llm.server";
import { getSettings } from "./messaging.server";
import { computeKpis } from "./metrics.server";
import { enqueue } from "./queue.server";
import { can, POSITION_INFO, teamDirectory, type Area, type Position } from "./team.server";

export const PERSONALITIES = {
  direct: "Short, clear and to the point. Lead with the answer.",
  friendly: "Warm and encouraging, but still concise.",
  detailed: "Thorough: explain the reasoning and the numbers behind each suggestion.",
} as const;
export type Personality = keyof typeof PERSONALITIES;

const MAX_MESSAGES_PER_HOUR = 40;
const MAX_TOOL_ROUNDS = 6;

export type Person = { id: string; position: Position; name: string };

export async function getAssistant(ctx: Ctx, userId: string) {
  const r = await ctx.db.from("assistants").select("*").eq("user_id", userId).maybeSingle();
  return r.data;
}

export async function nameAssistant(
  ctx: Ctx,
  userId: string,
  i: { name: string; personality: Personality },
): Promise<string> {
  const name = i.name.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) throw new Error("Give your assistant a name");
  must(
    await ctx.db
      .from("assistants")
      .upsert({ user_id: userId, name, personality: i.personality }, { onConflict: "user_id" }),
    "save assistant",
  );
  return `Your assistant is now called ${name}`;
}

export async function assistantHistory(ctx: Ctx, userId: string) {
  const r = must(
    await ctx.db
      .from("assistant_messages")
      .select("id,role,content,meta,created_at")
      .eq("user_id", userId)
      .order("id", { ascending: false })
      .limit(60),
    "history",
  );
  return r.reverse();
}

export async function clearHistory(ctx: Ctx, userId: string): Promise<string> {
  must(await ctx.db.from("assistant_messages").delete().eq("user_id", userId), "clear chat");
  return "Chat cleared";
}

// ───────────────────────── tools ─────────────────────────

type Tool = {
  area: Area;
  description: string;
  input: Record<string, unknown>;
  run: (ctx: Ctx, me: Person, args: Record<string, unknown>) => Promise<unknown>;
};

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const uuid = z.string().uuid();

async function leadSummary(ctx: Ctx, args: Record<string, unknown>) {
  let q = ctx.db
    .from("leads")
    .select(
      "id,business_name,stage,country,city,industry,lead_score,recommended_price,currency,expected_profit,needs_human,email,phone",
    )
    .order("updated_at", { ascending: false })
    .limit(Math.min(20, Math.max(1, Number(args["limit"] ?? 10))));
  const stage = str(args["stage"]);
  if (stage && (STAGES as readonly string[]).includes(stage)) q = q.eq("stage", stage);
  const country = str(args["country"]);
  if (country) q = q.eq("country", country.toUpperCase());
  const rows = must(await q, "leads");
  const search = str(args["search"])?.toLowerCase();
  return rows
    .filter(
      (l) => !search || `${l.business_name} ${l.city} ${l.industry}`.toLowerCase().includes(search),
    )
    .map((l) => ({
      id: l.id,
      name: l.business_name,
      stage: l.stage,
      where: [l.city, l.country].filter(Boolean).join(", "),
      industry: l.industry,
      score: l.lead_score,
      price: l.recommended_price != null ? money(l.recommended_price, l.currency) : null,
      profit: l.expected_profit != null ? money(l.expected_profit, l.currency) : null,
      needs_attention: l.needs_human,
      has_email: !!l.email,
      has_phone: !!l.phone,
    }));
}

export const TOOLS: Record<string, Tool> = {
  get_overview: {
    area: "read",
    description:
      "Today's numbers (leads, messages, replies, deals, money in the base currency), pending approvals, the active profit goal summary and the person's open tasks.",
    input: { type: "object", properties: {}, additionalProperties: false },
    run: async (ctx, me) => {
      const [k, g, tasks] = await Promise.all([
        computeKpis(ctx),
        goalView(ctx),
        ctx.db
          .from("tasks")
          .select("title,status,priority")
          .eq("assignee", me.id)
          .neq("status", "done")
          .limit(10),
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
        goal: g.goal
          ? {
              title: g.goal.title,
              deadline: g.goal.deadline,
              summary: g.plan?.summary,
              progressPct: g.plan?.progressPct,
            }
          : "No profit goal set",
        my_open_tasks: tasks.data ?? [],
      };
    },
  },
  get_goal_plan: {
    area: "read",
    description:
      "The active profit goal with collected profit, expected pipeline, days left, whether it is realistic, the best market and ranked actions.",
    input: { type: "object", properties: {}, additionalProperties: false },
    run: async (ctx) => {
      const g = await goalView(ctx);
      if (!g.plan || !g.goal)
        return "No active profit goal. A manager or the owner can set one on the dashboard.";
      const m = (n: number) => money(n, g.plan!.currency);
      return {
        goal: g.goal,
        collected: m(g.plan.realized),
        expected_from_pipeline: m(g.plan.weighted),
        still_needed: m(g.plan.gap),
        days_left: g.plan.daysLeft,
        feasibility: g.plan.feasibility,
        summary: g.plan.summary,
        best_market: g.plan.bestMarket,
        cold_outreach_maths: g.plan.cold,
        actions: g.plan.actions.map((a) => ({ ...a, value: m(a.value) })),
      };
    },
  },
  list_leads: {
    area: "read",
    description:
      "List leads, newest activity first. Optional filters: stage, country (ZA, AE, US), search text.",
    input: {
      type: "object",
      properties: {
        stage: { type: "string", enum: [...STAGES] },
        country: { type: "string", description: "Two-letter code: ZA, AE or US" },
        search: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
      additionalProperties: false,
    },
    run: (ctx, _me, args) => leadSummary(ctx, args),
  },
  get_lead: {
    area: "read",
    description:
      "Full details of one lead, including research notes, pricing and the last messages.",
    input: {
      type: "object",
      properties: { lead_id: { type: "string" } },
      required: ["lead_id"],
      additionalProperties: false,
    },
    run: async (ctx, _me, args) => {
      const id = uuid.parse(args["lead_id"]);
      const lead = must(await ctx.db.from("leads").select("*").eq("id", id).single(), "lead");
      const msgs = must(
        await ctx.db
          .from("messages")
          .select("direction,channel,body,status,created_at")
          .eq("lead_id", id)
          .order("created_at", { ascending: false })
          .limit(6),
        "messages",
      );
      return {
        ...lead,
        price: lead.recommended_price != null ? money(lead.recommended_price, lead.currency) : null,
        recent_messages: msgs.map((x) => ({ ...x, body: x.body.slice(0, 600) })),
      };
    },
  },
  list_tasks: {
    area: "read",
    description: "Tasks. scope 'mine' (default) or 'all' (the whole team).",
    input: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["mine", "all"] },
        include_done: { type: "boolean" },
      },
      additionalProperties: false,
    },
    run: async (ctx, me, args) => {
      let q = ctx.db
        .from("tasks")
        .select("id,title,details,status,priority,assignee,due_at,lead_id")
        .order("created_at", { ascending: false })
        .limit(30);
      if (args["scope"] !== "all") q = q.eq("assignee", me.id);
      if (!args["include_done"]) q = q.neq("status", "done");
      const [rows, team] = await Promise.all([q, teamDirectory(ctx)]);
      return must(rows, "tasks").map((t) => ({
        ...t,
        assignee: team.find((p) => p.userId === t.assignee)?.name ?? null,
      }));
    },
  },
  create_task: {
    area: "read",
    description:
      "Create a task. assignee is 'me' (default) or a team member's name; only owners and managers can assign to others.",
    input: {
      type: "object",
      properties: {
        title: { type: "string" },
        details: { type: "string" },
        assignee: { type: "string" },
        priority: { type: "string", enum: ["low", "normal", "high"] },
        due_at: { type: "string", description: "ISO date-time" },
        lead_id: { type: "string" },
      },
      required: ["title"],
      additionalProperties: false,
    },
    run: async (ctx, me, args) => {
      const title = str(args["title"])?.slice(0, 200);
      if (!title) return "A task needs a title";
      let assignee = me.id;
      const who = str(args["assignee"]);
      if (who && !["me", "myself", me.name.toLowerCase()].includes(who.toLowerCase())) {
        if (!(await can(ctx, me.id, "approve")))
          return "Only the owner or a manager can assign tasks to someone else. Created nothing.";
        const team = await teamDirectory(ctx);
        const match =
          team.find((p) => p.name.toLowerCase() === who.toLowerCase()) ??
          team.find((p) => p.name.toLowerCase().startsWith(who.toLowerCase()));
        if (!match)
          return `No team member called "${who}". Team: ${team.map((p) => p.name).join(", ")}`;
        assignee = match.userId;
      }
      const due = str(args["due_at"]);
      const leadId = str(args["lead_id"]);
      const r = must(
        await ctx.db
          .from("tasks")
          .insert({
            title,
            details: str(args["details"]),
            priority: (["low", "normal", "high"].includes(String(args["priority"]))
              ? args["priority"]
              : "normal") as string,
            assignee,
            created_by: me.id,
            source: "assistant",
            due_at: due && !Number.isNaN(Date.parse(due)) ? new Date(due).toISOString() : null,
            lead_id: leadId && uuid.safeParse(leadId).success ? leadId : null,
          })
          .select("id,title")
          .single(),
        "create task",
      );
      return { created: r };
    },
  },
  update_task: {
    area: "read",
    description: "Change a task's status (todo, doing, done).",
    input: {
      type: "object",
      properties: {
        task_id: { type: "string" },
        status: { type: "string", enum: ["todo", "doing", "done"] },
      },
      required: ["task_id", "status"],
      additionalProperties: false,
    },
    run: async (ctx, me, args) => {
      const id = uuid.parse(args["task_id"]);
      const t = must(
        await ctx.db.from("tasks").select("assignee,created_by").eq("id", id).single(),
        "task",
      );
      if (t.assignee !== me.id && t.created_by !== me.id && !(await can(ctx, me.id, "approve")))
        return "That task belongs to someone else.";
      const status = String(args["status"]);
      must(
        await ctx.db
          .from("tasks")
          .update({ status, completed_at: status === "done" ? ctx.now().toISOString() : null })
          .eq("id", id),
        "update task",
      );
      return `Task marked ${status}`;
    },
  },
  add_lead: {
    area: "crm",
    description:
      "Add a business to the CRM (deduplicated). ZOE then researches it automatically. Only add real businesses the person named or found.",
    input: {
      type: "object",
      properties: {
        business_name: { type: "string" },
        country: { type: "string", enum: ["ZA", "AE", "US"] },
        city: { type: "string" },
        industry: { type: "string" },
        contact_name: { type: "string" },
        email: { type: "string" },
        phone: { type: "string" },
        website_url: { type: "string" },
      },
      required: ["business_name", "country"],
      additionalProperties: false,
    },
    run: async (ctx, me, args) => {
      const name = str(args["business_name"])!;
      const country = String(args["country"]).toUpperCase();
      const row = {
        business_name: name,
        country,
        currency: country === "US" ? "USD" : country === "AE" ? "AED" : "ZAR",
        city: str(args["city"]),
        industry: str(args["industry"]),
        contact_name: str(args["contact_name"]),
        email: normalizeEmail(str(args["email"])),
        phone: str(args["phone"]),
        website_url: str(args["website_url"]),
        source: "manual",
        dedupe_key: leadDedupeKey({
          business_name: name,
          city: str(args["city"]),
          phone: str(args["phone"]),
          email: str(args["email"]),
          country,
        }),
      };
      const r = await ctx.db.from("leads").insert(row).select("id").single();
      if (r.error)
        return /duplicate|unique/i.test(r.error.message)
          ? `${name} is already in the CRM`
          : r.error.message;
      await enqueue(
        ctx,
        "zoe_research",
        { leadId: r.data.id },
        { dedupeKey: `research:${r.data.id}` },
      );
      await logActivity(
        ctx,
        "SYSTEM",
        "lead_added",
        `${me.name}'s assistant added ${name} (${country})`,
        {
          leadId: r.data.id,
        },
      );
      return { added: r.data.id, next: "ZOE will research and score it shortly" };
    },
  },
  run_agent: {
    area: "crm",
    description:
      "Ask an agent to work on one lead: research (ZOE), price (JONES), first_touch (AXL drafts a first message; it goes through approvals and compliance), quote (JONES drafts a quote for the owner's approval).",
    input: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["research", "price", "first_touch", "quote"] },
        lead_id: { type: "string" },
      },
      required: ["action", "lead_id"],
      additionalProperties: false,
    },
    run: async (ctx, _me, args) => {
      const action = z.enum(["research", "price", "first_touch", "quote"]).parse(args["action"]);
      return runAgent(ctx, { action, leadId: uuid.parse(args["lead_id"]) });
    },
  },
  find_new_leads: {
    area: "approve",
    description:
      "Ask ZOE to search Google Places for businesses, e.g. 'dentists in Dubai, United Arab Emirates'. Uses the owner's Google key (may cost money), so only when asked.",
    input: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
      additionalProperties: false,
    },
    run: async (ctx, _me, args) =>
      runAgent(ctx, { action: "discover", query: String(args["query"]).slice(0, 200) }),
  },
};

// ───────────────────────── chat ─────────────────────────

function systemPrompt(me: Person, name: string, personality: Personality, today: string): string {
  return `You are ${name}, the personal AI assistant of ${me.name} (${POSITION_INFO[me.position].label}) at WisdomCorp, a web development agency based in South Africa that sells websites to businesses in South Africa, the United Arab Emirates and the United States.

Style: ${PERSONALITIES[personality]} Replies are read on a phone: keep them brief, use short bullet lists, no tables.

You help ${me.name} hit sales and profit goals by finding the highest-value next steps and doing the admin. Use the tools to look things up before answering questions about leads, money, goals or tasks.

Rules:
- Only state numbers, leads, clients and results that come from the tools. Never invent them.
- Be honest about whether a goal is realistic. Recommend concrete actions, most valuable first.
- You never message clients yourself. When asked to contact someone, ask AXL (run_agent first_touch); drafts go through the compliance checks and the approval queue. Say so.
- ${me.name}'s position allows: ${POSITION_INFO[me.position].can}. If asked for more, say who can do it.
- Quote prices in the client's own currency.
- Before adding leads or starting agents, make sure the person asked for it.

Today is ${today}.`;
}

/** Answer without AI: honest about the missing key, still useful. */
async function offlineReply(ctx: Ctx, me: Person, name: string): Promise<string> {
  const g = await goalView(ctx);
  const tasks = must(
    await ctx.db.from("tasks").select("title").eq("assignee", me.id).neq("status", "done").limit(5),
    "tasks",
  );
  const lines = [
    `I'm ${name}. My AI isn't switched on yet: the owner needs to add the Claude API key (ANTHROPIC_API_KEY) in the app's secrets. Until then, here's what I can show you:`,
  ];
  if (g.plan) {
    lines.push("", `Goal: ${g.plan.summary}`);
    for (const a of g.plan.actions.slice(0, 3)) lines.push(`• ${a.title}`);
  } else lines.push("", "No profit goal is set yet. Set one on the dashboard.");
  lines.push("", tasks.length ? "Your open tasks:" : "You have no open tasks.");
  for (const t of tasks) lines.push(`• ${t.title}`);
  return lines.join("\n");
}

export async function assistantChat(
  ctx: Ctx,
  me: Person,
  text: string,
): Promise<{ reply: string; tools: string[] }> {
  const assistant = await getAssistant(ctx, me.id);
  if (!assistant) throw new Error("Name your assistant first");
  const hourAgo = new Date(ctx.now().getTime() - 3_600_000).toISOString();
  const recent = await ctx.db
    .from("assistant_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", me.id)
    .eq("role", "user")
    .gte("created_at", hourAgo);
  if ((recent.count ?? 0) >= MAX_MESSAGES_PER_HOUR)
    throw new Error("You've reached the hourly message limit for your assistant. Try again later.");

  const history = await assistantHistory(ctx, me.id);
  must(
    await ctx.db.from("assistant_messages").insert({ user_id: me.id, role: "user", content: text }),
    "save message",
  );

  const settings = await getSettings(ctx);
  const ai = anthropicFor(ctx, settings.ai_model);
  if (!ai) {
    const reply = await offlineReply(ctx, me, assistant.name);
    await saveReply(ctx, me.id, reply, []);
    return { reply, tools: [] };
  }

  const allowed: string[] = [];
  for (const [n, t] of Object.entries(TOOLS)) if (await can(ctx, me.id, t.area)) allowed.push(n);
  const tools = allowed.map((n) => ({
    name: n,
    description: TOOLS[n]!.description,
    input_schema: TOOLS[n]!.input as Anthropic.Beta.BetaTool.InputSchema,
  }));
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...history.slice(-20).map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    })),
    { role: "user", content: text },
  ];
  const used: string[] = [];
  const today = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: settings.timezone,
  }).format(ctx.now());

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    let res: Anthropic.Beta.BetaMessage;
    try {
      res = await ai.client.beta.messages.create({
        model: ai.model,
        max_tokens: 4000,
        system: systemPrompt(me, assistant.name, assistant.personality as Personality, today),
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
      await logLlmUsage(ctx, ai.model, "ASSISTANT", "chat", null, msg);
      throw new Error(`${assistant.name} couldn't reach the AI service: ${msg}`);
    }
    await logLlmUsage(ctx, ai.model, "ASSISTANT", "chat", res.usage);
    if (res.stop_reason !== "tool_use") {
      const reply =
        res.stop_reason === "refusal"
          ? "I can't help with that one."
          : res.content
              .flatMap((b) => (b.type === "text" ? [b.text] : []))
              .join("\n")
              .trim() || "Done.";
      await saveReply(ctx, me.id, reply, used);
      return { reply, tools: used };
    }
    messages.push({ role: "assistant", content: res.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const b of res.content) {
      if (b.type !== "tool_use") continue;
      used.push(b.name);
      const tool = TOOLS[b.name];
      let out: unknown;
      let isError = false;
      try {
        if (!tool || !allowed.includes(b.name)) throw new Error("Not allowed for this position");
        // Re-check at call time: positions can change mid-conversation.
        if (!(await can(ctx, me.id, tool.area))) throw new Error("Not allowed for this position");
        out = await tool.run(ctx, me, (b.input ?? {}) as Record<string, unknown>);
      } catch (e) {
        isError = true;
        out = e instanceof Error ? e.message : String(e);
      }
      results.push({
        type: "tool_result",
        tool_use_id: b.id,
        content: typeof out === "string" ? out : JSON.stringify(out).slice(0, 12_000),
        ...(isError ? { is_error: true } : {}),
      });
    }
    messages.push({ role: "user", content: results });
  }
  const reply = "That took too many steps. Could you break it into smaller requests?";
  await saveReply(ctx, me.id, reply, used);
  return { reply, tools: used };
}

async function saveReply(ctx: Ctx, userId: string, reply: string, tools: string[]) {
  must(
    await ctx.db.from("assistant_messages").insert({
      user_id: userId,
      role: "assistant",
      content: reply.slice(0, 20_000),
      meta: { tools },
    }),
    "save reply",
  );
}
