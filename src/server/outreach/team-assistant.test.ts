// @vitest-environment node
/**
 * End-to-end tests for markets (UAE/USA), team positions, profit goals, personal assistants,
 * the Gmail connect button and the scheduler secret. Real code against real Postgres with the
 * real migrations; only Google and Anthropic are faked. Requires PGHOST/PGPORT/PGUSER.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, pgClient } from "@/test/pg-supabase";
import type { Ctx, Db } from "./ctx.server";
import { loadConnectedAccounts } from "./ctx.server";
import { axlFirstTouch, jonesDraftQuote, jonesPrice } from "./agents.server";
import { claimAdmin } from "./admin.server";
import { assistantChat, nameAssistant } from "./assistant.server";
import { goalView, planToTasks, setGoal } from "./goal.server";
import { gmailConnectFinish, gmailConnectStart } from "./gmail-connect.server";
import { checkCronRequest } from "./cron-auth.server";
import {
  Forbidden,
  inviteMember,
  joinTeam,
  me,
  requireApprovalRight,
  requireArea,
} from "./team.server";

type Db0 = NonNullable<Awaited<ReturnType<typeof createTestDatabase>>>;
const db0 = await createTestDatabase();
const d = db0 ? describe : describe.skip;

d("markets, team, goals, assistants and Gmail connect", () => {
  const db = db0 as Db0;
  const env: Record<string, string> = {};
  const users: Record<string, { email: string | null; confirmed: boolean }> = {};
  let anthropic: (body: Record<string, unknown>) => Record<string, unknown> = () => ({});
  const anthropicBodies: Record<string, unknown>[] = [];
  const json = (b: unknown, status = 200) =>
    new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      const p = new URLSearchParams(String(init?.body));
      if (p.get("grant_type") === "authorization_code")
        return p.get("code") === "good-code"
          ? json({
              access_token: "at",
              refresh_token: "rt-123",
              scope:
                "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly",
            })
          : json({ error: "invalid_grant" }, 400);
      return json({ access_token: "at2" });
    }
    if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/profile"))
      return json({ emailAddress: "Hello@WisdomCorp.test" });
    if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages/send"))
      return json({ id: "g1", threadId: "t1" });
    if (url.startsWith("https://api.anthropic.com/")) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      anthropicBodies.push(body);
      return json({
        id: "msg",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        stop_sequence: null,
        usage: { input_tokens: 500, output_tokens: 100 },
        ...anthropic(body),
      });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;

  const ctx: Ctx = {
    db: pgClient(db.sql) as unknown as Db,
    env,
    fetch: fetchImpl,
    now: () => new Date(),
    authUser: async (id) => users[id] ?? null,
  };
  const ids: Record<string, string> = {};
  const addUser = async (key: string, email: string, confirmed = true) => {
    const [u] = await db.sql`insert into auth.users (email) values (${email}) returning id`;
    ids[key] = u!["id"] as string;
    users[ids[key]!] = { email, confirmed };
    return ids[key]!;
  };

  beforeAll(async () => {
    await db.sql`update outreach_settings set sender_name = 'Wisdom', preferred_channels = '{email}', quiet_hours_start = 0, quiet_hours_end = 0, operating_mode = 'supervised', agents_active = true`;
    Object.assign(env, {
      GMAIL_CLIENT_ID: "cid",
      GMAIL_CLIENT_SECRET: "csecret",
      ADMIN_SETUP_CODE: "setup-code",
    });
    const owner = await addUser("owner", "owner@test");
    expect((await claimAdmin(ctx, owner, "setup-code")).ok).toBe(true);
  }, 60_000);
  afterAll(async () => db && (await db.drop()));

  it("prices US leads in dollars from the US price list, and quotes in dollars", async () => {
    const [l] =
      await db.sql`insert into leads (business_name, country, city, email, website_status, google_reviews, dedupe_key, stage)
      values ('Miami Dental', 'US', 'Miami', 'hi@miamidental.test', 'outdated', 120, 'miami-dental', 'qualified') returning id`;
    ids["miami"] = l!["id"] as string;
    // Business Website $1,000 +10% established +8% Miami metro, rounded.
    expect(await jonesPrice(ctx, { leadId: ids["miami"]! })).toBe("$1,200");
    const [lead] = await db.sql`select * from leads where id = ${ids["miami"]!}`;
    expect(lead!["currency"]).toBe("USD");
    expect(lead!["recommended_service"]).toBe("business-website");
    expect(Number(lead!["estimated_cost"])).toBe(500); // 36.8h × R250 ÷ 18
    expect(lead!["price_reason"]).toContain("$1,000");
    await jonesDraftQuote(ctx, { leadId: ids["miami"]!, reason: "test" });
    const [q] = await db.sql`select currency, total from quotes where lead_id = ${ids["miami"]!}`;
    expect(q!["currency"]).toBe("USD");
    const [a] = await db.sql`select title from approvals where lead_id = ${ids["miami"]!}`;
    expect(a!["title"]).toContain("$1,200");
  });

  it("blocks US marketing email until a postal address is set, then adds it as a footer", async () => {
    env["GMAIL_REFRESH_TOKEN"] = "manual";
    env["GMAIL_SENDER"] = "hello@wisdomcorp.test";
    await db.sql`delete from quotes`;
    await db.sql`update leads set stage = 'qualified' where id = ${ids["miami"]!}`;
    expect(await axlFirstTouch(ctx, { leadId: ids["miami"]! })).toBe("blocked");
    const [n] = await db.sql`select title from notifications where dedupe_key = 'setup:us-address'`;
    expect(n!["title"]).toMatch(/business address/);
    await db.sql`update outreach_settings set business_address = '1 Main Rd, Pretoria 0002, South Africa'`;
    expect(await axlFirstTouch(ctx, { leadId: ids["miami"]! })).toBe("pending_approval");
    const [m] = await db.sql`select body from messages where lead_id = ${ids["miami"]!}`;
    expect(m!["body"]).toContain("reply STOP");
    expect(m!["body"]).toContain("WisdomCorp · 1 Main Rd, Pretoria 0002, South Africa");
    expect(m!["body"]).toMatch(/quick chat/); // US: standard approach, follow-ups allowed
    expect(m!["body"]).toMatch(/UAE, the US and South Africa/);
    delete env["GMAIL_REFRESH_TOKEN"];
    delete env["GMAIL_SENDER"];
  });

  it("asks UAE businesses for consent first", async () => {
    const [l] =
      await db.sql`insert into leads (business_name, country, city, email, website_status, dedupe_key, stage, currency)
      values ('Dubai Gym', 'AE', 'Dubai', 'hi@dubaigym.test', 'none', 'dubai-gym', 'qualified', 'AED') returning id`;
    env["GMAIL_REFRESH_TOKEN"] = "manual";
    env["GMAIL_SENDER"] = "hello@wisdomcorp.test";
    await jonesPrice(ctx, { leadId: l!["id"] as string });
    const [lead] =
      await db.sql`select currency, recommended_price from leads where id = ${l!["id"]}`;
    expect(lead!["currency"]).toBe("AED");
    expect(Number(lead!["recommended_price"])).toBe(5950); // AED 5,500 + 8% Dubai metro
    await axlFirstTouch(ctx, { leadId: l!["id"] as string });
    const [m] = await db.sql`select body from messages where lead_id = ${l!["id"]}`;
    expect(m!["body"]).toMatch(/would you be open to me sending/i);
    delete env["GMAIL_REFRESH_TOKEN"];
    delete env["GMAIL_SENDER"];
  });

  it("invites co-workers who join with their confirmed email and get a position", async () => {
    const sales = await addUser("sales", "Sipho@Test.com", false);
    expect((await me(ctx, sales)).position).toBeNull();
    expect(
      await inviteMember(ctx, ids["owner"]!, {
        email: "sipho@test.com",
        position: "sales",
        displayName: "Sipho",
      }),
    ).toBe("Invited sipho@test.com as sales");
    // Unconfirmed email: no invite shown, joining refused.
    expect((await me(ctx, sales)).invite).toBeNull();
    expect((await joinTeam(ctx, sales)).ok).toBe(false);
    users[sales]!.confirmed = true;
    expect((await me(ctx, sales)).invite).toEqual({ position: "sales" });
    expect(await joinTeam(ctx, sales)).toEqual({
      ok: true,
      message: "You joined WisdomCorp as sales.",
    });
    const who = await me(ctx, sales);
    expect(who.position).toBe("sales");
    expect(who.displayName).toBe("Sipho");
    expect((await joinTeam(ctx, sales)).ok).toBe(false); // invite used
    // A stranger with no invite gets nothing.
    const stranger = await addUser("stranger", "x@test.com");
    expect((await joinTeam(ctx, stranger)).ok).toBe(false);
    await expect(requireArea(ctx, stranger, "read")).rejects.toBeInstanceOf(Forbidden);
  });

  it("enforces positions on the server: sales can't change settings; managers approve only routine messages", async () => {
    await expect(requireArea(ctx, ids["sales"]!, "settings")).rejects.toThrow(/Only the owner/);
    await expect(requireArea(ctx, ids["sales"]!, "finance")).rejects.toBeInstanceOf(Forbidden);
    expect(await requireArea(ctx, ids["sales"]!, "crm")).toBe("sales");
    const mgr = await addUser("mgr", "mgr@test.com");
    await inviteMember(ctx, ids["owner"]!, { email: "mgr@test.com", position: "manager" });
    await joinTeam(ctx, mgr);
    const [routine] = await db.sql`select id from approvals where kind = 'send_message' limit 1`;
    const [deal] =
      await db.sql`insert into approvals (kind, title, reason) values ('discount','Big discount','test') returning id`;
    await expect(requireApprovalRight(ctx, mgr, routine!["id"] as string)).resolves.toBeUndefined();
    await expect(requireApprovalRight(ctx, mgr, deal!["id"] as string)).rejects.toThrow(
      /Only the owner/,
    );
    await expect(
      requireApprovalRight(ctx, ids["owner"]!, deal!["id"] as string),
    ).resolves.toBeUndefined();
    await expect(
      requireApprovalRight(ctx, ids["sales"]!, routine!["id"] as string),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("plans a $3,000-by-Monday goal from real data and turns actions into tasks once", async () => {
    const deadline = new Date(Date.now() + 4 * 86_400_000).toISOString();
    await setGoal(ctx, ids["owner"]!, {
      title: "$3,000 by Monday",
      target: 3000,
      currency: "USD",
      deadline,
    });
    await db.sql`update leads set stage = 'negotiating' where id = ${ids["miami"]!}`;
    const v = await goalView(ctx);
    expect(v.goal?.target).toBe(3000);
    expect(v.plan?.realized).toBe(0);
    expect(v.plan?.bestMarket?.country).toBeTruthy();
    expect(v.plan?.actions.map((a) => a.title)).toContain("Close Miami Dental");
    const first = await planToTasks(ctx, ids["owner"]!);
    expect(first).toMatch(/^\d+ new tasks? added$/);
    expect(await planToTasks(ctx, ids["owner"]!)).toBe("0 new tasks added");
    // Setting a new goal archives the old one.
    await setGoal(ctx, ids["owner"]!, { title: "R50k", target: 50000, currency: "ZAR", deadline });
    const [{ n }] =
      (await db.sql`select count(*)::int as n from goals where status = 'active'`) as unknown as [
        { n: number },
      ];
    expect(n).toBe(1);
    await expect(
      setGoal(ctx, ids["owner"]!, {
        title: "past",
        target: 1,
        currency: "USD",
        deadline: "2020-01-01T00:00:00Z",
      }),
    ).rejects.toThrow(/future/);
  });

  it("personal assistant without an AI key answers honestly from real data", async () => {
    await nameAssistant(ctx, ids["sales"]!, { name: "  Nova  ", personality: "friendly" });
    const r = await assistantChat(
      ctx,
      { id: ids["sales"]!, position: "sales", name: "Sipho" },
      "What should I do today?",
    );
    expect(r.reply).toMatch(/^I'm Nova\. My AI isn't switched on yet/);
    expect(r.reply).toContain("Goal:");
    const rows =
      await db.sql`select role from assistant_messages where user_id = ${ids["sales"]!} order by id`;
    expect(rows.map((x) => x["role"])).toEqual(["user", "assistant"]);
  });

  it("personal assistant uses tools within the person's position and records usage", async () => {
    env["ANTHROPIC_API_KEY"] = "sk-ant-test";
    let step = 0;
    anthropic = () => {
      step++;
      if (step === 1)
        return {
          stop_reason: "tool_use",
          content: [
            { type: "text", text: "Let me add that." },
            {
              type: "tool_use",
              id: "tu1",
              name: "create_task",
              input: { title: "Call Miami Dental", priority: "high" },
            },
            {
              type: "tool_use",
              id: "tu2",
              name: "create_task",
              input: { title: "Their job", assignee: "mgr" },
            },
          ],
        };
      return {
        stop_reason: "end_turn",
        content: [{ type: "text", text: "Added **Call Miami Dental** to your tasks." }],
      };
    };
    const r = await assistantChat(
      ctx,
      { id: ids["sales"]!, position: "sales", name: "Sipho" },
      "Remind me to call Miami Dental",
    );
    expect(r.reply).toBe("Added **Call Miami Dental** to your tasks.");
    expect(r.tools).toEqual(["create_task", "create_task"]);
    const tasks =
      await db.sql`select title, assignee, source from tasks where source = 'assistant'`;
    expect(tasks).toHaveLength(1); // sales can't assign to the manager
    expect(tasks[0]!["assignee"]).toBe(ids["sales"]);
    // The second request carried both tool results, the refused one explained.
    const second = anthropicBodies[1]!["messages"] as { role: string; content: unknown }[];
    const results = JSON.stringify(second[second.length - 1]!.content);
    expect(results).toContain("Only the owner or a manager can assign tasks");
    // Sales is not offered owner-only tools.
    const offered = (anthropicBodies[0]!["tools"] as { name: string }[]).map((t) => t.name);
    expect(offered).toContain("add_lead");
    expect(offered).not.toContain("find_new_leads");
    expect(String(anthropicBodies[0]!["system"])).toContain("You are Nova");
    const usage = await db.sql`select count(*)::int as n from api_usage where agent = 'ASSISTANT'`;
    expect(usage[0]!["n"]).toBe(2);

    // A viewer's assistant can't add leads even if the model asks.
    const viewer = await addUser("viewer", "v@test.com");
    await inviteMember(ctx, ids["owner"]!, { email: "v@test.com", position: "viewer" });
    await joinTeam(ctx, viewer);
    await nameAssistant(ctx, viewer, { name: "Echo", personality: "direct" });
    step = 0;
    anthropicBodies.length = 0;
    anthropic = () =>
      ++step === 1
        ? {
            stop_reason: "tool_use",
            content: [
              {
                type: "tool_use",
                id: "x",
                name: "add_lead",
                input: { business_name: "Sneaky", country: "US" },
              },
            ],
          }
        : { stop_reason: "end_turn", content: [{ type: "text", text: "I can't add leads." }] };
    await assistantChat(ctx, { id: viewer, position: "viewer", name: "V" }, "add Sneaky");
    expect((await db.sql`select id from leads where business_name = 'Sneaky'`).length).toBe(0);
    expect(JSON.stringify(anthropicBodies[1]!["messages"])).toContain(
      "Not allowed for this position",
    );
    delete env["ANTHROPIC_API_KEY"];
  });

  it("connects Gmail with the button: owner only, state checked once, token stored server-side", async () => {
    const start = await gmailConnectStart(ctx, ids["owner"]!, "https://app.wisdomcorp.test");
    expect(start.ok).toBe(true);
    const url = new URL((start as { url: string }).url);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://app.wisdomcorp.test/api/oauth/google/callback",
    );
    expect(url.searchParams.get("access_type")).toBe("offline");
    const state = url.searchParams.get("state")!;
    await expect(gmailConnectStart(ctx, ids["owner"]!, "http://evil.test")).rejects.toThrow(
      /https/,
    );

    expect(
      (await gmailConnectFinish(ctx, { state: "forged", code: "good-code", error: null })).ok,
    ).toBe(false);
    const done = await gmailConnectFinish(ctx, { state, code: "good-code", error: null });
    expect(done).toEqual({ ok: true, email: "hello@wisdomcorp.test" });
    // The state is single-use.
    expect((await gmailConnectFinish(ctx, { state, code: "good-code", error: null })).ok).toBe(
      false,
    );
    const [cred] = await db.sql`select account, secret from channel_credentials`;
    expect(cred!["account"]).toBe("hello@wisdomcorp.test");
    expect((cred!["secret"] as { refresh_token: string }).refresh_token).toBe("rt-123");

    // A sales person's state is refused even with a valid code.
    const s2 = await gmailConnectStart(ctx, ids["sales"]!, "https://app.wisdomcorp.test");
    const st2 = new URL((s2 as { url: string }).url).searchParams.get("state")!;
    expect(await gmailConnectFinish(ctx, { state: st2, code: "good-code", error: null })).toEqual({
      ok: false,
      message: "Only the owner can connect the mailbox",
    });

    // New contexts pick up the connected mailbox.
    const fresh: Ctx = { ...ctx, env: { GMAIL_CLIENT_ID: "cid", GMAIL_CLIENT_SECRET: "cs" } };
    await loadConnectedAccounts(fresh);
    expect(fresh.env["GMAIL_REFRESH_TOKEN"]).toBe("rt-123");
    expect(fresh.env["GMAIL_SENDER"]).toBe("hello@wisdomcorp.test");
  });

  it("authenticates the scheduler with CRON_SECRET", async () => {
    const req = (auth?: string) =>
      new Request("https://x/api/cron/tick", auth ? { headers: { authorization: auth } } : {});
    expect((await checkCronRequest({}, req("Bearer x")))?.status).toBe(503);
    expect((await checkCronRequest({ CRON_SECRET: "s3cret" }, req()))?.status).toBe(401);
    expect((await checkCronRequest({ CRON_SECRET: "s3cret" }, req("Bearer nope")))?.status).toBe(
      401,
    );
    expect(await checkCronRequest({ CRON_SECRET: "s3cret" }, req("Bearer s3cret"))).toBeNull();
    expect(await checkCronRequest({ LOVABLE_CRON_SECRET: "old" }, req("Bearer old"))).toBeNull();
  });
});
