import { describe, expect, it } from "vitest";
import { classifyCommand, computeInsights, deriveCoreState, heldAction, ZOE_EXAMPLES } from "./zoe";

describe("Z.O.E command routing", () => {
  it.each([
    ["Find 30 construction companies in Johannesburg without websites", "leads"],
    ["Analyse these leads and rank them by client potential", "leads"],
    ["Research this company's estimated business size", "business"],
    ["Prepare a website proposal", "communication"],
    ["Draft an outreach email", "communication"],
    ["Summarise client responses", "communication"],
    ["Identify businesses that need follow-ups", "workflow"],
    ["Generate a weekly performance report", "strategic"],
    ["What is our pipeline worth?", "financial"],
    ["Hello", "business"],
  ])("%s → %s", (text, module) => {
    expect(classifyCommand(text).module).toBe(module);
  });

  it("every example chip routes somewhere sensible and gets a tidy title", () => {
    for (const x of ZOE_EXAMPLES) expect(classifyCommand(x).title.length).toBeGreaterThan(5);
    const long = classifyCommand("draft ".repeat(40));
    expect(long.title.length).toBeLessThanOrEqual(90);
    expect(long.title.startsWith("Draft")).toBe(true);
  });

  it("reads urgency", () => {
    expect(classifyCommand("Urgent: summarise replies").priority).toBe("high");
    expect(classifyCommand("Weekly report, no rush").priority).toBe("low");
    expect(classifyCommand("Weekly report").priority).toBe("normal");
  });
});

describe("actions held for approval", () => {
  it("holds spending and client contact, not lookups", () => {
    expect(heldAction("find_new_leads", { query: "x" })?.area).toBe("approve");
    expect(heldAction("run_agent", { action: "first_touch" })?.area).toBe("crm");
    expect(heldAction("run_agent", { action: "quote" })).not.toBeNull();
    expect(heldAction("run_agent", { action: "research" })).toBeNull();
    expect(heldAction("rank_leads", {})).toBeNull();
    expect(heldAction("create_task", { title: "x" })).toBeNull();
  });
});

describe("AI core state", () => {
  const base = {
    listening: false,
    speaking: false,
    awaitingReply: false,
    toolsRunning: false,
    flash: null,
  };
  it("follows real signals in priority order", () => {
    expect(deriveCoreState(base)).toBe("idle");
    expect(deriveCoreState({ ...base, awaitingReply: true })).toBe("thinking");
    expect(deriveCoreState({ ...base, awaitingReply: true, toolsRunning: true })).toBe("executing");
    expect(deriveCoreState({ ...base, flash: "completed" })).toBe("completed");
    expect(deriveCoreState({ ...base, flash: "error" })).toBe("error");
    expect(deriveCoreState({ ...base, speaking: true, flash: "completed" })).toBe("speaking");
    expect(deriveCoreState({ ...base, listening: true, speaking: true })).toBe("listening");
  });
});

describe("learning metrics", () => {
  const now = new Date("2026-12-06T10:00:00Z");
  const lead = (id: string, source: string, stage: string, industry = "Construction") => ({
    id,
    source,
    stage,
    industry,
    country: "ZA",
    last_contacted_at: stage === "new" ? null : "2026-12-01T00:00:00Z",
  });
  const msg = (
    lead_id: string,
    direction: string,
    created_at: string,
    kind = "first_touch",
    channel = "email",
  ) => ({
    lead_id,
    direction,
    channel,
    kind: direction === "inbound" ? "inbound" : kind,
    status: direction === "inbound" ? "received" : "sent",
    created_at,
  });

  it("computes sources, response rates and conversion only from real rows", () => {
    const r = computeInsights({
      leads: [
        lead("a", "google_places", "won"),
        lead("b", "google_places", "contacted"),
        lead("c", "enquiry", "replied", "Dentists"),
        lead("d", "manual", "new"),
      ],
      messages: [
        msg("a", "outbound", "2026-12-01T09:00:00Z"),
        msg("a", "inbound", "2026-12-01T12:00:00Z"),
        msg("b", "outbound", "2026-12-01T09:00:00Z"),
        msg("c", "outbound", "2026-12-02T09:00:00Z", "followup"),
        msg("c", "inbound", "2026-12-01T08:00:00Z"), // before the follow-up: doesn't count
      ],
      tasks: [
        { assignee: "u1", status: "done", completed_at: "2026-12-05T00:00:00Z" },
        { assignee: "u1", status: "todo", completed_at: null },
      ],
      people: [
        { userId: "u1", name: "Wisdom" },
        { userId: "u2", name: "Idle" },
      ],
      operations: [{ status: "completed" }, { status: "failed" }, { status: "queued" }],
      now,
    });
    expect(r.leadSources[0]).toMatchObject({ key: "google_places", total: 2, hits: 1, rate: 50 });
    expect(r.channels).toEqual([{ key: "email", total: 3, hits: 1, rate: 33 }]);
    expect(r.approaches.find((x) => x.key === "first_touch")).toMatchObject({ total: 2, hits: 1 });
    expect(r.approaches.find((x) => x.key === "followup")).toMatchObject({ total: 1, hits: 0 });
    expect(r.conversion[0]).toMatchObject({ key: "Construction", total: 2, hits: 1, rate: 50 });
    expect(r.team).toEqual([{ name: "Wisdom", open: 1, done30d: 1 }]);
    expect(r.zoe).toEqual({ completed: 1, failed: 1, successRate: 50 });
    expect(r.basis).toEqual({ leads: 4, messagesSent: 3, contacted: 3 });
  });

  it("is empty, not invented, with no data", () => {
    const r = computeInsights({
      leads: [],
      messages: [],
      tasks: [],
      people: [],
      operations: [],
      now,
    });
    expect(r.leadSources).toEqual([]);
    expect(r.channels).toEqual([]);
    expect(r.zoe.successRate).toBe(0);
  });
});
