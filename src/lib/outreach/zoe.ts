/**
 * Z.O.E (Zonal Operations & Execution) — pure logic shared by the server engine and the
 * command-centre UI: intelligence modules, command routing, which actions must wait for a
 * person's approval, the AI core's visual state, and the metrics behind "memory & learning".
 * No I/O here, so all of it is unit-tested.
 */

export const ZOE_MODULE_IDS = [
  "business",
  "leads",
  "communication",
  "workflow",
  "financial",
  "strategic",
] as const;
export type ZoeModule = (typeof ZOE_MODULE_IDS)[number];

export const ZOE_MODULES: Record<
  ZoeModule,
  { code: string; name: string; description: string; capabilities: string[]; example: string }
> = {
  business: {
    code: "BI",
    name: "Business Intelligence",
    description: "Researches companies, industries, locations, competitors and potential clients.",
    capabilities: ["Company research", "Size estimates", "Website checks"],
    example: "Research this company's estimated business size: ",
  },
  leads: {
    code: "LI",
    name: "Lead Intelligence",
    description: "Finds, analyses, qualifies and scores potential customers from 1–100.",
    capabilities: ["Discovery", "Qualification", "Scoring 1–100"],
    example: "Analyse our leads and rank them by client potential",
  },
  communication: {
    code: "CI",
    name: "Communication Intelligence",
    description:
      "Drafts emails, WhatsApp messages and client replies. Nothing is sent without approval.",
    capabilities: ["Email drafts", "WhatsApp drafts", "Reply summaries"],
    example: "Summarise client responses from this week",
  },
  workflow: {
    code: "WI",
    name: "Workflow Intelligence",
    description: "Organises tasks, assigns responsibilities, tracks deadlines and progress.",
    capabilities: ["Tasks", "Assignments", "Follow-ups due"],
    example: "Identify businesses that need follow-ups",
  },
  financial: {
    code: "FI",
    name: "Financial Intelligence",
    description: "Estimates deal values, tracks revenue opportunities and business performance.",
    capabilities: ["Deal values", "Pipeline", "Revenue"],
    example: "What is our pipeline worth and which deals are closest to paying?",
  },
  strategic: {
    code: "SI",
    name: "Strategic Intelligence",
    description: "Analyses performance and recommends practical ways to improve WisdomCorp.",
    capabilities: ["Weekly reports", "Insights", "Recommendations"],
    example: "Generate a weekly performance report",
  },
};

export const ZOE_EXAMPLES = [
  "Find 30 construction companies in Johannesburg without websites",
  "Analyse our leads and rank them by client potential",
  "Research this company's estimated business size: ",
  "Prepare a website proposal for ",
  "Draft an outreach email to ",
  "Summarise client responses",
  "Identify businesses that need follow-ups",
  "Generate a weekly performance report",
];

// First match wins, so the more specific modules come first.
const RULES: [ZoeModule, RegExp][] = [
  [
    "communication",
    /\b(e-?mail|draft|whats ?app|message|repl(y|ies)|respon|proposal|outreach|write to|pitch)/i,
  ],
  ["strategic", /\b(report|performance|improve|strateg|recommend|review|weekly|monthly|insight)/i],
  [
    "financial",
    /\b(value|revenue|deal|price|pricing|quote|invoice|profit|pipeline|cash|financ|paid|payment)/i,
  ],
  ["workflow", /\b(follow[- ]?ups?|assign|deadline|task|schedul|remind|to-?do|organis|organiz)/i],
  ["leads", /\b(find|leads?|rank|score|qualif|prospect|discover|without (a )?websites?)/i],
  ["business", /\b(research|compan|business|industry|competitor|market|size)/i],
];

export function classifyCommand(text: string): {
  module: ZoeModule;
  priority: "low" | "normal" | "high";
  title: string;
} {
  const t = text.trim().replace(/\s+/g, " ");
  const module = RULES.find(([, re]) => re.test(t))?.[0] ?? "business";
  const priority = /\b(urgent|asap|immediately|today|now)\b/i.test(t)
    ? "high"
    : /\b(when you can|low priority|no rush|someday)\b/i.test(t)
      ? "low"
      : "normal";
  const short = t.length > 90 ? `${t.slice(0, 87).replace(/\s+\S*$/, "")}…` : t;
  return { module, priority, title: short.charAt(0).toUpperCase() + short.slice(1) };
}

/**
 * Actions Z.O.E may not take on her own: anything that spends money or prepares contact with a
 * client or a financial commitment. They are held on the operation until a person with the
 * right position approves them. Returns null when the action may run straight away.
 */
export function heldAction(
  tool: string,
  args: Record<string, unknown>,
): { label: string; area: "crm" | "approve" } | null {
  if (tool === "find_new_leads")
    return {
      label: `Search Google Places for "${String(args["query"] ?? "").slice(0, 120)}" (paid API, uses your Google key)`,
      area: "approve",
    };
  if (tool === "run_agent" && args["action"] === "first_touch")
    return {
      label:
        "Ask AXL to draft a first message to this client (it then waits in Approvals before sending)",
      area: "crm",
    };
  if (tool === "run_agent" && args["action"] === "quote")
    return {
      label:
        "Ask JONES to prepare a quote (a financial commitment; the owner approves it before it is sent)",
      area: "crm",
    };
  return null;
}

// ───────────────────────── AI core state ─────────────────────────

export type CoreState =
  "idle" | "listening" | "thinking" | "executing" | "speaking" | "completed" | "error";

/**
 * What the AI core shows, from real signals only: the microphone, speech output, a request in
 * flight, an operation whose tools are running on the server, and the last outcome.
 */
export function deriveCoreState(s: {
  listening: boolean;
  speaking: boolean;
  awaitingReply: boolean;
  toolsRunning: boolean;
  flash: "completed" | "error" | null;
}): CoreState {
  if (s.listening) return "listening";
  if (s.speaking) return "speaking";
  if (s.toolsRunning) return "executing";
  if (s.awaitingReply) return "thinking";
  if (s.flash) return s.flash;
  return "idle";
}

export const CORE_COPY: Record<CoreState, { label: string; detail: string }> = {
  idle: { label: "Standing by", detail: "Ready for your next instruction." },
  listening: { label: "Listening", detail: "Speak your instruction. Tap the microphone to stop." },
  thinking: { label: "Thinking", detail: "Reading your instruction and planning the steps." },
  executing: { label: "Executing", detail: "Running tools against WisdomCorp's live data." },
  speaking: { label: "Speaking", detail: "Reading my answer aloud. Tap Interrupt to stop." },
  completed: { label: "Done", detail: "The last operation finished. Details are in the task log." },
  error: {
    label: "Attention needed",
    detail: "The last operation failed. The reason is shown below.",
  },
};

// ───────────────────────── memory & learning metrics ─────────────────────────

const REPLIED = ["replied", "interested", "negotiating", "won"];
const SENT = ["sent", "delivered", "read"];

export type InsightRow = { key: string; total: number; hits: number; rate: number };

const pct = (hits: number, total: number) => (total ? Math.round((hits / total) * 100) : 0);
const rank = (rows: InsightRow[]) =>
  rows.sort((a, b) => b.rate - a.rate || b.total - a.total).slice(0, 6);

export function computeInsights(input: {
  leads: {
    id: string;
    source: string;
    stage: string;
    industry: string | null;
    country: string | null;
    last_contacted_at: string | null;
  }[];
  messages: {
    lead_id: string;
    direction: string;
    channel: string;
    kind: string;
    status: string;
    created_at: string;
  }[];
  tasks: { assignee: string | null; status: string; completed_at: string | null }[];
  people: { userId: string; name: string }[];
  operations: { status: string }[];
  now: Date;
}) {
  const { leads, messages } = input;

  // Lead sources: how many leads from each source went on to reply and to buy.
  const bySource = new Map<string, { total: number; replied: number; won: number }>();
  for (const l of leads) {
    const s = bySource.get(l.source) ?? { total: 0, replied: 0, won: 0 };
    s.total++;
    if (REPLIED.includes(l.stage)) s.replied++;
    if (l.stage === "won") s.won++;
    bySource.set(l.source, s);
  }
  const leadSources = [...bySource.entries()]
    .map(([key, s]) => ({
      key,
      total: s.total,
      hits: s.won,
      rate: pct(s.won, s.total),
      replied: s.replied,
    }))
    .sort((a, b) => b.hits - a.hits || b.replied - a.replied || b.total - a.total);

  // A sent message "worked" when the same lead wrote back after it.
  const inbound = new Map<string, string[]>();
  for (const m of messages)
    if (m.direction === "inbound")
      inbound.set(m.lead_id, [...(inbound.get(m.lead_id) ?? []), m.created_at]);
  const answered = (m: { lead_id: string; created_at: string }) =>
    (inbound.get(m.lead_id) ?? []).some((t) => t > m.created_at);
  const sent = messages.filter((m) => m.direction === "outbound" && SENT.includes(m.status));
  const group = (key: (m: (typeof sent)[number]) => string) => {
    const g = new Map<string, { total: number; hits: number }>();
    for (const m of sent) {
      const k = key(m);
      const x = g.get(k) ?? { total: 0, hits: 0 };
      x.total++;
      if (answered(m)) x.hits++;
      g.set(k, x);
    }
    return rank([...g.entries()].map(([k, x]) => ({ key: k, ...x, rate: pct(x.hits, x.total) })));
  };

  // Conversion by industry, among leads that were actually contacted.
  const contacted = leads.filter((l) => l.last_contacted_at);
  const byIndustry = new Map<string, { total: number; hits: number }>();
  for (const l of contacted) {
    const k = l.industry?.trim() || "Unknown industry";
    const x = byIndustry.get(k) ?? { total: 0, hits: 0 };
    x.total++;
    if (l.stage === "won") x.hits++;
    byIndustry.set(k, x);
  }

  const monthAgo = new Date(input.now.getTime() - 30 * 86_400_000).toISOString();
  const team = input.people
    .map((p) => {
      const mine = input.tasks.filter((t) => t.assignee === p.userId);
      return {
        name: p.name,
        open: mine.filter((t) => t.status !== "done").length,
        done30d: mine.filter((t) => t.status === "done" && (t.completed_at ?? "") >= monthAgo)
          .length,
      };
    })
    .filter((p) => p.open || p.done30d)
    .sort((a, b) => b.done30d - a.done30d);

  const finished = input.operations.filter((o) => ["completed", "failed"].includes(o.status));
  return {
    leadSources,
    channels: group((m) => m.channel),
    approaches: group((m) => m.kind),
    conversion: rank(
      [...byIndustry.entries()].map(([k, x]) => ({ key: k, ...x, rate: pct(x.hits, x.total) })),
    ),
    team,
    zoe: {
      completed: finished.filter((o) => o.status === "completed").length,
      failed: finished.filter((o) => o.status === "failed").length,
      successRate: pct(finished.filter((o) => o.status === "completed").length, finished.length),
    },
    basis: { leads: leads.length, messagesSent: sent.length, contacted: contacted.length },
  };
}
export type Insights = ReturnType<typeof computeInsights>;
