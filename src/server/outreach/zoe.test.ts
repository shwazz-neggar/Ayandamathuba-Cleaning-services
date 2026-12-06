// @vitest-environment node
/**
 * Z.O.E end to end: real engine code against real Postgres with the real migrations; only
 * Anthropic is faked. Covers honest failure without a key, tool use with execution history,
 * actions held for approval, position checks on approval, and approved-only memory.
 * Requires PGHOST/PGPORT/PGUSER (skipped otherwise).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, pgClient } from "@/test/pg-supabase";
import type { Ctx, Db } from "./ctx.server";
import { claimAdmin } from "./admin.server";
import { inviteMember, joinTeam } from "./team.server";
import {
  addMemory,
  approveOperation,
  createOperation,
  decideMemory,
  executeOperation,
  giveFeedback,
  overview,
  rejectOperation,
} from "./zoe.server";

type Db0 = NonNullable<Awaited<ReturnType<typeof createTestDatabase>>>;
const db0 = await createTestDatabase();
const d = db0 ? describe : describe.skip;

d("Z.O.E command centre engine", () => {
  const db = db0 as Db0;
  const env: Record<string, string> = {};
  const users: Record<string, { email: string | null; confirmed: boolean }> = {};
  let anthropic: (body: Record<string, unknown>) => Record<string, unknown> = () => ({});
  const bodies: Record<string, unknown>[] = [];
  const json = (b: unknown, status = 200) =>
    new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://api.anthropic.com/")) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      return json({
        id: "msg",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        stop_sequence: null,
        usage: { input_tokens: 400, output_tokens: 80 },
        ...anthropic(body),
      });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const ctx: Ctx = {
    db: pgClient(db?.sql) as unknown as Db,
    env,
    fetch: fetchImpl,
    now: () => new Date(),
    authUser: async (id) => users[id] ?? null,
  };
  const ids: Record<string, string> = {};
  const addUser = async (key: string, email: string) => {
    const [u] = await db.sql`insert into auth.users (email) values (${email}) returning id`;
    ids[key] = u!["id"] as string;
    users[ids[key]!] = { email, confirmed: true };
    return ids[key]!;
  };
  const person = (key: string, position: "owner" | "sales" | "viewer") => ({
    id: ids[key]!,
    position,
    name: key,
  });
  const events = async (opId: string) =>
    (await db.sql`select kind, text from zoe_events where operation_id = ${opId} order by id`).map(
      (r) => `${r["kind"]}: ${r["text"]}`,
    );
  const op = async (opId: string) =>
    (await db.sql`select * from zoe_operations where id = ${opId}`)[0]!;

  beforeAll(async () => {
    env["ADMIN_SETUP_CODE"] = "setup";
    await claimAdmin(ctx, await addUser("owner", "owner@test"), "setup");
    for (const [k, pos] of [
      ["sales", "sales"],
      ["viewer", "viewer"],
    ] as const) {
      const id = await addUser(k, `${k}@test`);
      await inviteMember(ctx, ids["owner"]!, { email: `${k}@test`, position: pos });
      await joinTeam(ctx, id);
    }
    await db.sql`insert into leads (business_name, country, city, industry, dedupe_key, stage, lead_score, score_reasons, website_status, source)
      values ('Joburg Builders', 'ZA', 'Johannesburg', 'Construction', 'jb', 'qualified', 82, '["No website"]', 'none', 'google_places'),
             ('Soweto Roofing', 'ZA', 'Johannesburg', 'Construction', 'sr', 'researched', 64, '["Outdated site"]', 'outdated', 'manual'),
             ('Opted Out Co', 'ZA', 'Johannesburg', 'Construction', 'oo', 'qualified', 99, '[]', 'none', 'manual')`;
    await db.sql`update leads set opted_out = true where dedupe_key = 'oo'`;
  }, 60_000);
  afterAll(async () => db && (await db.drop()));

  it("fails honestly without an AI key and records the history", async () => {
    const me = person("sales", "sales");
    const { id, module } = await createOperation(
      ctx,
      me,
      "Find 30 construction companies in Johannesburg without websites",
    );
    expect(module).toBe("leads");
    expect((await op(id))["status"]).toBe("queued");
    const r = await executeOperation(ctx, me, id);
    expect(r.status).toBe("failed");
    expect(r.reply).toMatch(/ANTHROPIC_API_KEY.*Nothing was executed/);
    const row = await op(id);
    expect(row["status"]).toBe("failed");
    expect(row["completed_at"]).not.toBeNull();
    expect(await events(id)).toEqual([
      "created: Instruction from sales, routed to Lead Intelligence",
      "started: Z.O.E started work",
      expect.stringMatching(/^failed: The AI isn't connected/),
    ]);
    await expect(executeOperation(ctx, me, id)).rejects.toThrow(/already failed/);
  });

  it("runs tools, logs each step, and only reports what the tools returned", async () => {
    env["ANTHROPIC_API_KEY"] = "sk-ant-test";
    bodies.length = 0;
    let step = 0;
    anthropic = () =>
      ++step === 1
        ? {
            stop_reason: "tool_use",
            content: [
              { type: "tool_use", id: "t1", name: "rank_leads", input: { city: "johannesburg" } },
            ],
          }
        : {
            stop_reason: "end_turn",
            content: [
              {
                type: "text",
                text: "Joburg Builders ranks first (82).\nNext: research Soweto Roofing.",
              },
            ],
          };
    const me = person("sales", "sales");
    const { id } = await createOperation(
      ctx,
      me,
      "Analyse our leads and rank them by client potential",
    );
    const r = await executeOperation(ctx, me, id);
    expect(r).toEqual({ status: "completed", reply: expect.stringContaining("Joburg Builders") });
    const row = await op(id);
    expect(row["tools_used"]).toEqual(["rank_leads"]);
    expect(row["needs_approval"]).toBe(false);
    expect(await events(id)).toContain("tool: Ranking leads by client potential");
    // The tool result Z.O.E saw: highest score first, opted-out lead excluded.
    const toolResult = JSON.stringify((bodies[1]!["messages"] as unknown[]).at(-1));
    expect(toolResult.indexOf("Joburg Builders")).toBeLessThan(
      toolResult.indexOf("Soweto Roofing"),
    );
    expect(toolResult).not.toContain("Opted Out Co");
    // Her rules and persona are in the system prompt.
    const system = String(bodies[0]!["system"]);
    expect(system).toContain("Z.O.E (Zonal Operations & Execution)");
    expect(system).toMatch(/Never say something was done unless a tool result confirms it/);
    expect(system).toContain("Lead Intelligence");
    const usage = await db.sql`select count(*)::int as n from api_usage where agent = 'ZOE'`;
    expect(usage[0]!["n"]).toBe(2);
  });

  it("holds paid searches for approval; only someone allowed can run them", async () => {
    let step = 0;
    anthropic = () =>
      ++step === 1
        ? {
            stop_reason: "tool_use",
            content: [
              {
                type: "tool_use",
                id: "t2",
                name: "find_new_leads",
                input: { query: "construction companies in Johannesburg" },
              },
            ],
          }
        : {
            stop_reason: "end_turn",
            content: [
              { type: "text", text: "The search is waiting for your approval. It has not run." },
            ],
          };
    const owner = person("owner", "owner");
    const { id } = await createOperation(ctx, owner, "Find construction companies in Johannesburg");
    const r = await executeOperation(ctx, owner, id);
    expect(r.status).toBe("queued");
    const row = await op(id);
    expect(row["needs_approval"]).toBe(true);
    expect(row["pending_actions"]).toEqual([
      expect.objectContaining({ tool: "find_new_leads", area: "approve" }),
    ]);
    expect(row["tools_used"]).toEqual([]); // nothing ran
    const toolResult = JSON.stringify((bodies.at(-1)!["messages"] as unknown[]).at(-1));
    expect(toolResult).toContain("HELD FOR APPROVAL");

    // Sales didn't give the instruction and can't approve.
    await expect(approveOperation(ctx, person("sales", "sales"), id)).rejects.toThrow(
      /Only the person who gave the instruction/,
    );
    // The owner approves; with no Google key the search fails and says so.
    expect(await approveOperation(ctx, owner, id)).toBe("Approved, but the actions failed");
    const after = await op(id);
    expect(after["status"]).toBe("failed");
    expect(after["needs_approval"]).toBe(false);
    expect(after["result"]).toMatch(/FAILED/);
    const h = await events(id);
    expect(h).toContain("approved: Approved by owner");
    expect(h.some((e) => e.startsWith("tool_error:"))).toBe(true);
    await expect(approveOperation(ctx, owner, id)).rejects.toThrow(/nothing waiting/);
  });

  it("declining a held action runs nothing", async () => {
    let step = 0;
    anthropic = () =>
      ++step === 1
        ? {
            stop_reason: "tool_use",
            content: [
              {
                type: "tool_use",
                id: "t3",
                name: "find_new_leads",
                input: { query: "dentists in Dubai" },
              },
            ],
          }
        : { stop_reason: "end_turn", content: [{ type: "text", text: "Waiting for approval." }] };
    const owner = person("owner", "owner");
    const { id } = await createOperation(ctx, owner, "Find dentists in Dubai");
    await executeOperation(ctx, owner, id);
    expect(await rejectOperation(ctx, owner, id)).toBe("Declined. Nothing was run.");
    const row = await op(id);
    expect(row["status"]).toBe("cancelled");
    expect(row["completed_at"]).not.toBeNull();
  });

  it("a viewer is never offered tools that change data", async () => {
    bodies.length = 0;
    anthropic = () => ({
      stop_reason: "end_turn",
      content: [{ type: "text", text: "Read only." }],
    });
    const v = person("viewer", "viewer");
    const { id } = await createOperation(ctx, v, "Add Sneaky Ltd as a lead");
    await executeOperation(ctx, v, id);
    const offered = (bodies[0]!["tools"] as { name: string }[]).map((t) => t.name);
    expect(offered).toContain("rank_leads");
    expect(offered).not.toContain("add_lead");
    expect(offered).not.toContain("find_new_leads");
  });

  it("learns only from approved lessons, which then reach her prompt", async () => {
    const sales = person("sales", "sales");
    const owner = person("owner", "owner");
    const [last] =
      await db.sql`select id from zoe_operations where created_by = ${ids["sales"]!} and status = 'completed' limit 1`;
    expect(
      await giveFeedback(ctx, sales, {
        operationId: last!["id"] as string,
        helpful: false,
        note: "Always show the lead's city in rankings",
      }),
    ).toMatch(/proposal/);
    expect(
      await addMemory(ctx, owner, {
        category: "outreach",
        content: "Construction firms reply to short emails",
      }),
    ).toBe("Lesson saved and active");
    const [proposed] = await db.sql`select id from zoe_memory where status = 'proposed'`;

    bodies.length = 0;
    anthropic = () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "Noted." }] });
    const a = await createOperation(ctx, sales, "Summarise client responses");
    await executeOperation(ctx, sales, a.id);
    let system = String(bodies[0]!["system"]);
    expect(system).toContain("Construction firms reply to short emails");
    expect(system).not.toContain("Always show the lead's city"); // not approved yet
    expect(system).toContain("Analyse our leads and rank them"); // remembers recent work

    await decideMemory(ctx, owner, { id: proposed!["id"] as string, decision: "approve" });
    bodies.length = 0;
    const b = await createOperation(ctx, sales, "Identify businesses that need follow-ups");
    expect(b.module).toBe("workflow");
    await executeOperation(ctx, sales, b.id);
    system = String(bodies[0]!["system"]);
    expect(system).toContain("Always show the lead's city in rankings");
  });

  it("overview figures come from the live database", async () => {
    await db.sql`update leads set researched_at = now() where dedupe_key in ('jb','sr')`;
    const o = await overview(ctx);
    expect(o.leadsResearched).toBe(2);
    expect(o.leadsResearchedWeek).toBe(2);
    expect(o.connections).toEqual({ ai: true, places: false, gmail: false });
    expect(o.insights.zoe.completed).toBeGreaterThan(0);
    expect(o.insights.zoe.failed).toBeGreaterThan(0);
    expect(o.insights.leadSources.find((s) => s.key === "google_places")?.total).toBe(1);
    delete env["ANTHROPIC_API_KEY"];
  });
});
