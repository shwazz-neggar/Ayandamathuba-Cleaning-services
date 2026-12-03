// @vitest-environment node
/**
 * End-to-end engine tests: the real agent code runs against a real Postgres database with the
 * real migrations (see src/test/pg-supabase.ts). Only the outside world is faked — Google Places,
 * websites, Gmail and the Anthropic API — via an injected fetch.
 * Requires PGHOST/PGPORT/PGUSER for a local Postgres; skipped otherwise.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type postgres from "postgres";
import { createTestDatabase, pgClient } from "@/test/pg-supabase";
import type { Ctx, Db } from "./ctx.server";
import { axlFirstTouch, jjHandleInbound, jonesCreateInvoice, zoeDiscover } from "./agents.server";
import { ingestInbound, queueOutbound, getLead, getSettings } from "./messaging.server";
import { enqueue, runJobs } from "./queue.server";
import { HANDLERS, runTick } from "./tick.server";
import { claimAdmin, convertEnquiry, decideApproval, isAdmin, recordPayment } from "./admin.server";
import { handleMetaEvent, verifyMetaSubscription } from "./webhook.server";
import { createHmac } from "node:crypto";
import { computeKpis } from "./metrics.server";

// Real clock: the job queue's claim_jobs() compares run_at with the database clock. Quiet hours are disabled below.
const NOW = new Date();
const GMAIL_ENV = {
  GMAIL_CLIENT_ID: "id",
  GMAIL_CLIENT_SECRET: "secret",
  GMAIL_REFRESH_TOKEN: "refresh",
  GMAIL_SENDER: "hello@wisdomcorp.test",
};

type Call = { url: string; init: RequestInit | undefined };

function fakeWorld() {
  const calls: Call[] = [];
  const inbox: { id: string; threadId: string; from: string; subject: string; text: string }[] = [];
  let anthropicReply: Record<string, unknown> | null = null;
  let gmailSendStatus = 200;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    if (url.startsWith("https://places.googleapis.com/")) {
      return json({
        places: [
          {
            id: "place-thabo",
            displayName: { text: "Thabo's Plumbing" },
            formattedAddress: "12 Church St, Pretoria",
            nationalPhoneNumber: "012 345 6789",
            websiteUri: "http://thabosplumbing.co.za",
            rating: 4.4,
            userRatingCount: 45,
            primaryTypeDisplayName: { text: "Plumber" },
            businessStatus: "OPERATIONAL",
          },
          {
            id: "place-lerato",
            displayName: { text: "Lerato Hair Studio" },
            formattedAddress: "3 Main Rd, Pretoria",
            internationalPhoneNumber: "+27 82 123 4567",
            rating: 4.6,
            userRatingCount: 40,
            primaryTypeDisplayName: { text: "Hair salon" },
            businessStatus: "OPERATIONAL",
          },
          {
            id: "place-closed",
            displayName: { text: "Closed Co" },
            businessStatus: "CLOSED_PERMANENTLY",
          },
        ],
      });
    }
    if (url.startsWith("http://thabosplumbing.co.za")) {
      return new Response(
        `<html><body><table width="600" bgcolor="#fff"><tr><td>Thabo's Plumbing — call us! info@thabosplumbing.co.za</td></tr></table><p>&copy; 2016 Thabo's</p></body></html>`,
        { status: 200 },
      );
    }
    if (url === "https://oauth2.googleapis.com/token") return json({ access_token: "tok" });
    if (url === "https://gmail.googleapis.com/gmail/v1/users/me/messages/send") {
      if (gmailSendStatus !== 200) return json({ error: "nope" }, gmailSendStatus);
      return json({ id: `gm-${calls.length}`, threadId: "thread-1" });
    }
    if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages?"))
      return json({ messages: inbox.map((m) => ({ id: m.id })) });
    const one = /users\/me\/messages\/([^?]+)\?format=full/.exec(url);
    if (one) {
      const m = inbox.find((x) => x.id === one[1])!;
      const data = Buffer.from(`${m.text}\n\nOn Tue, WisdomCorp wrote:\n> earlier`).toString(
        "base64url",
      );
      return json({
        id: m.id,
        threadId: m.threadId,
        internalDate: String(NOW.getTime()),
        payload: {
          mimeType: "text/plain",
          headers: [
            { name: "From", value: m.from },
            { name: "Subject", value: m.subject },
            { name: "Message-ID", value: `<${m.id}@mail>` },
          ],
          body: { data },
        },
      });
    }
    if (url.startsWith("https://api.anthropic.com/")) {
      if (!anthropicReply)
        return json({ type: "error", error: { type: "api_error", message: "unexpected" } }, 500);
      return json({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content: [{ type: "text", text: JSON.stringify(anthropicReply) }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 1000, output_tokens: 200 },
      });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return {
    calls,
    inbox,
    fetchImpl,
    setAnthropic: (r: Record<string, unknown> | null) => (anthropicReply = r),
    setGmailSendStatus: (s: number) => (gmailSendStatus = s),
    sent: () => calls.filter((c) => c.url.endsWith("/messages/send")),
  };
}

const PG = !!process.env["PGHOST"];

describe.skipIf(!PG)("outreach engine against Postgres", () => {
  let db: { sql: postgres.Sql; drop: () => Promise<void> };
  let world: ReturnType<typeof fakeWorld>;
  let env: Record<string, string>;
  let ctx: Ctx;
  const users: Record<string, { email: string | null; confirmed: boolean }> = {};
  const leadByName = async (name: string) =>
    (await db.sql`select * from leads where business_name = ${name}`)[0]!;

  beforeAll(async () => {
    db = (await createTestDatabase())!;
    world = fakeWorld();
    env = { GOOGLE_PLACES_API_KEY: "places-key" };
    ctx = {
      db: pgClient(db.sql) as unknown as Db,
      env,
      fetch: world.fetchImpl,
      now: () => NOW,
      authUser: async (id) => users[id] ?? null,
    };
    await db.sql`update outreach_settings set industries = '{plumbers}', target_cities = '{Pretoria}', website_url = 'https://wisdomcorp.test', owner_email = 'owner@wisdomcorp.test', sender_name = 'Wisdom', quiet_hours_start = 0, quiet_hours_end = 0`;
  }, 60_000);
  afterAll(async () => db && (await db.drop()));

  it("ZOE discovers businesses via Places without duplicates", async () => {
    expect(await zoeDiscover(ctx, { query: "plumbers in Pretoria, South Africa" })).toBe(
      "2 new of 3",
    );
    expect(await zoeDiscover(ctx, { query: "plumbers in Pretoria, South Africa" })).toBe(
      "0 new of 3",
    );
    const leads =
      await db.sql`select business_name, stage, city, dedupe_key from leads order by business_name`;
    expect(leads.map((l) => l["business_name"])).toEqual([
      "Lerato Hair Studio",
      "Thabo's Plumbing",
    ]);
    expect(leads[1]!["dedupe_key"]).toBe("tel:27123456789");
    const jobs = await db.sql`select type from jobs where status = 'queued'`;
    expect(jobs.filter((j) => j["type"] === "zoe_research")).toHaveLength(2);
  });

  it("manual mode: the scheduler does nothing on its own", async () => {
    await db.sql`delete from jobs`;
    const r = await runTick(ctx);
    const plan = await db.sql`select result from jobs where type = 'doom_plan'`;
    expect(plan[0]!["result"]).toBe("agents paused");
    expect(r.failed).toBe(0);
  });

  it("supervised mode: research → pricing → first-touch drafts wait for approval; nothing is sent", async () => {
    Object.assign(env, GMAIL_ENV);
    await db.sql`update outreach_settings set operating_mode = 'supervised', agents_active = true`;
    for (let i = 0; i < 4; i++) await runTick(ctx, { maxJobs: 50 });
    const thabo = await leadByName("Thabo's Plumbing");
    expect(thabo["email"]).toBe("info@thabosplumbing.co.za");
    expect(thabo["website_status"]).toBe("outdated");
    expect(thabo["lead_score"]).toBeGreaterThanOrEqual(55);
    expect(thabo["stage"]).toBe("qualified");
    expect(Number(thabo["recommended_price"])).toBeGreaterThan(Number(thabo["min_price"]));
    expect(thabo["price_reason"]).toBeTruthy();
    const msgs = await db.sql`select * from messages where lead_id = ${thabo["id"]}`;
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!["status"]).toBe("pending_approval");
    expect(msgs[0]!["body"]).toContain("reply STOP");
    expect(msgs[0]!["body"]).toMatch(/would you be open to me sending/i); // POPIA consent-first wording
    const appr = await db.sql`select kind from approvals where message_id = ${msgs[0]!["id"]}`;
    expect(appr[0]!["kind"]).toBe("send_message");
    // Lerato has no email; WhatsApp needs opt-in, so AXL flags it for a human instead of pretending.
    const lerato = await leadByName("Lerato Hair Studio");
    expect(lerato["needs_human"]).toBe(true);
    expect(world.sent()).toHaveLength(0);
  });

  it("owner approval sends via Gmail and moves the lead to contacted (no follow-ups under POPIA)", async () => {
    const thabo = await leadByName("Thabo's Plumbing");
    const [msg] = await db.sql`select id from messages where lead_id = ${thabo["id"]}`;
    await db.sql`update messages set status = 'approved' where id = ${msg!["id"]}`;
    await db.sql`update approvals set status = 'approved' where message_id = ${msg!["id"]}`;
    await enqueue(
      ctx,
      "send_message",
      { messageId: msg!["id"] as string },
      { dedupeKey: `send:${msg!["id"]}` },
    );
    await runJobs(ctx, HANDLERS, { maxJobs: 5, budgetMs: 10_000 });
    expect(world.sent()).toHaveLength(1);
    const raw = Buffer.from(
      JSON.parse(String(world.sent()[0]!.init!.body)).raw,
      "base64url",
    ).toString();
    expect(raw).toContain("To: info@thabosplumbing.co.za");
    const lead = await getLead(ctx, thabo["id"] as string);
    expect(lead.stage).toBe("contacted");
    expect(lead.contact_consent).toBe("requested");
    expect(lead.next_followup_at).toBeNull();
    const [m] = await db.sql`select status, external_id from messages where id = ${msg!["id"]}`;
    expect(m!["status"]).toBe("sent");
  });

  it("re-running the first touch never sends a duplicate", async () => {
    const thabo = await leadByName("Thabo's Plumbing");
    expect(await axlFirstTouch(ctx, { leadId: thabo["id"] as string })).toMatch(/^skipped/);
    await db.sql`update leads set stage = 'qualified' where id = ${thabo["id"]}`;
    expect(await axlFirstTouch(ctx, { leadId: thabo["id"] as string })).toBe("duplicate");
    await db.sql`update leads set stage = 'contacted' where id = ${thabo["id"]}`;
  });

  it("Gmail polling ignores unknown senders and hands prospect replies to JJ", async () => {
    world.inbox.push({
      id: "in-1",
      threadId: "thread-1",
      from: "Thabo <info@thabosplumbing.co.za>",
      subject: "Re: A website idea",
      text: "Thanks. Can you send me a quote?",
    });
    world.inbox.push({
      id: "in-2",
      threadId: "other",
      from: "Bank <alerts@bank.test>",
      subject: "Statement",
      text: "Your statement",
    });
    await db.sql`delete from jobs`;
    await runTick(ctx, { maxJobs: 50 });
    const inbound = await db.sql`select body, intent from messages where direction = 'inbound'`;
    expect(inbound).toHaveLength(1); // the bank email is private and never stored
    expect(inbound[0]!["body"]).toBe("Thanks. Can you send me a quote?"); // quoted history stripped
    expect(inbound[0]!["intent"]).toBe("request_quote");
    const quotes = await db.sql`select * from quotes`;
    expect(quotes).toHaveLength(1);
    expect(quotes[0]!["status"]).toBe("pending_approval");
    const kinds = (await db.sql`select kind from notifications`).map((n) => n["kind"]);
    expect(kinds).toEqual(expect.arrayContaining(["new_response", "quote_request"]));
    const thabo = await leadByName("Thabo's Plumbing");
    expect(thabo["stage"]).toBe("interested");
    // Polling again does not duplicate the message
    await db.sql`delete from jobs`;
    await runTick(ctx, { maxJobs: 50 });
    expect(await db.sql`select id from messages where direction = 'inbound'`).toHaveLength(1);
  });

  it("legal language is always escalated, even if the AI model says otherwise", async () => {
    env["ANTHROPIC_API_KEY"] = "test-key";
    world.setAnthropic({
      intent: "interested",
      sentiment: "positive",
      needs_human: false,
      human_reason: "",
      reply: "Great, let's chat!",
      offered_price: null,
    });
    const thabo = await leadByName("Thabo's Plumbing");
    const id = await ingestInbound(ctx, {
      channel: "email",
      from: "info@thabosplumbing.co.za",
      name: "Thabo",
      externalId: "in-legal",
      threadId: "thread-1",
      subject: "Re: quote",
      body: "I will get my lawyer involved if you keep emailing",
      at: NOW.toISOString(),
    });
    await jjHandleInbound(ctx, { messageId: id! });
    const lead = await getLead(ctx, thabo["id"] as string);
    expect(lead.needs_human).toBe(true);
    const [reply] =
      await db.sql`select status from messages where idempotency_key = ${`reply:${id}`}`;
    expect(reply!["status"]).toBe("pending_approval");
    const notes = await db.sql`select priority from notifications where kind = 'escalation'`;
    expect(notes[0]!["priority"]).toBe("high");
  });

  it("autonomous mode: a discount below the floor still needs the owner's approval", async () => {
    await db.sql`update outreach_settings set operating_mode = 'autonomous'`;
    const thabo = await leadByName("Thabo's Plumbing");
    await db.sql`update leads set needs_human = false where id = ${thabo["id"]}`;
    const floor = Math.round(Number(thabo["min_price"]) * 0.8);
    world.setAnthropic({
      intent: "negotiating",
      sentiment: "neutral",
      needs_human: false,
      human_reason: "",
      reply: `We can do it for R${floor}.`,
      offered_price: floor,
    });
    const id = await ingestInbound(ctx, {
      channel: "email",
      from: "info@thabosplumbing.co.za",
      name: "Thabo",
      externalId: "in-nego",
      threadId: "thread-1",
      subject: "Re: quote",
      body: "Can you do it cheaper?",
      at: NOW.toISOString(),
    });
    await jjHandleInbound(ctx, { messageId: id! });
    const [appr] =
      await db.sql`select a.kind from approvals a join messages m on m.id = a.message_id where m.idempotency_key = ${`reply:${id}`}`;
    expect(appr!["kind"]).toBe("discount");
    const usage =
      await db.sql`select provider, cost_usd from api_usage where provider = 'anthropic'`;
    expect(usage.length).toBeGreaterThan(0);
    expect(Number(usage[0]!["cost_usd"])).toBeGreaterThan(0);
  });

  it("autonomous mode: a routine reply is sent automatically", async () => {
    const thabo = await leadByName("Thabo's Plumbing");
    await db.sql`update leads set needs_human = false where id = ${thabo["id"]}`;
    world.setAnthropic({
      intent: "question_services",
      sentiment: "positive",
      needs_human: false,
      human_reason: "",
      reply: "Yes, hosting is included for the first year.",
      offered_price: null,
    });
    const before = world.sent().length;
    const id = await ingestInbound(ctx, {
      channel: "email",
      from: "info@thabosplumbing.co.za",
      name: "Thabo",
      externalId: "in-hosting",
      threadId: "thread-1",
      subject: "Re: quote",
      body: "Do you do hosting?",
      at: NOW.toISOString(),
    });
    await jjHandleInbound(ctx, { messageId: id! });
    await runJobs(ctx, HANDLERS, { maxJobs: 5, budgetMs: 10_000 });
    expect(world.sent().length).toBe(before + 1);
  });

  it("opt-out suppresses the contact everywhere and blocks further messages", async () => {
    const thabo = await leadByName("Thabo's Plumbing");
    const id = await ingestInbound(ctx, {
      channel: "email",
      from: "info@thabosplumbing.co.za",
      name: "Thabo",
      externalId: "in-stop",
      threadId: "thread-1",
      subject: "Re",
      body: "STOP",
      at: NOW.toISOString(),
    });
    await jjHandleInbound(ctx, { messageId: id! });
    const lead = await getLead(ctx, thabo["id"] as string);
    expect(lead.opted_out).toBe(true);
    expect(lead.stage).toBe("lost");
    expect((await db.sql`select address from suppression_list`).map((r) => r["address"])).toEqual(
      expect.arrayContaining(["info@thabosplumbing.co.za", "27123456789"]),
    );
    expect(
      await db.sql`select id from messages where lead_id = ${lead.id} and status = 'pending_approval'`,
    ).toHaveLength(0);
    const res = await queueOutbound(ctx, {
      lead,
      settings: await getSettings(ctx),
      channel: "email",
      address: "info@thabosplumbing.co.za",
      kind: "manual",
      subject: "Hi",
      body: "Just checking in again",
      agent: "AXL",
      ownerApproved: true,
    });
    expect(res.status).toBe("blocked");
  });

  it("a permanently rejected send is marked failed and raises an integration alert", async () => {
    world.setGmailSendStatus(400);
    const [l] =
      await db.sql`insert into leads (business_name, email, dedupe_key, stage, country) values ('Mpho Bakery', 'mpho@bakery.test', 'email:mpho@bakery.test', 'qualified', 'US') returning *`;
    const lead = await getLead(ctx, l!["id"] as string);
    const res = await queueOutbound(ctx, {
      lead,
      settings: await getSettings(ctx),
      channel: "email",
      address: "mpho@bakery.test",
      kind: "manual",
      subject: "Hi",
      body: "Hello from WisdomCorp",
      agent: "AXL",
      ownerApproved: true,
    });
    expect(res.status).toBe("queued");
    await runJobs(ctx, HANDLERS, { maxJobs: 5, budgetMs: 10_000 });
    const [m] = await db.sql`select status, error from messages where id = ${res.messageId}`;
    expect(m!["status"]).toBe("failed");
    expect(
      (await db.sql`select id from notifications where kind = 'integration_failed'`).length,
    ).toBeGreaterThan(0);
    world.setGmailSendStatus(200);
  });

  it("failing jobs back off, then die and alert the owner", async () => {
    await db.sql`delete from jobs`;
    await enqueue(
      ctx,
      "zoe_research",
      { leadId: "00000000-0000-0000-0000-000000000000" },
      { maxAttempts: 2 },
    );
    await runJobs(ctx, HANDLERS, { maxJobs: 5, budgetMs: 10_000 });
    let [j] = await db.sql`select status, attempts, run_at from jobs`;
    expect(j!["status"]).toBe("queued");
    expect(new Date(j!["run_at"] as string).getTime()).toBeGreaterThan(NOW.getTime());
    await db.sql`update jobs set run_at = now() - interval '1 minute'`;
    await runJobs(ctx, HANDLERS, { maxJobs: 5, budgetMs: 10_000 });
    [j] = await db.sql`select status from jobs`;
    expect(j!["status"]).toBe("dead");
  });

  it("invoices are created from quotes and payments update their status", async () => {
    const [q] = await db.sql`select id, total, lead_id from quotes limit 1`;
    await db.sql`update quotes set status = 'accepted' where id = ${q!["id"]}`;
    const number = await jonesCreateInvoice(ctx, { quoteId: q!["id"] as string });
    expect(number).toMatch(/^INV-/);
    expect(await jonesCreateInvoice(ctx, { quoteId: q!["id"] as string })).toBe(number); // idempotent
    const [inv] = await db.sql`select id from invoices where number = ${number}`;
    await db.sql`insert into payments (invoice_id, amount, method, verified_by) values (${inv!["id"]}, ${q!["total"]}, 'eft', gen_random_uuid())`;
    const [after] = await db.sql`select status from invoices where id = ${inv!["id"]}`;
    expect(after!["status"]).toBe("paid");
    const k = await computeKpis(ctx);
    expect(k.revenueCollected).toBe(Number(q!["total"]));
    expect(k.leadsTotal).toBe(3);
  });
  it("admin can only be claimed with the setup code, and only once", async () => {
    const [u1] = await db.sql`insert into auth.users (email) values ('owner@test') returning id`;
    const [u2] = await db.sql`insert into auth.users (email) values ('stranger@test') returning id`;
    const owner = u1!["id"] as string;
    expect((await claimAdmin(ctx, owner, "anything")).ok).toBe(false); // no code configured
    env["ADMIN_SETUP_CODE"] = "correct-horse";
    expect((await claimAdmin(ctx, owner, "wrong")).ok).toBe(false);
    expect((await claimAdmin(ctx, owner, "correct-horse")).ok).toBe(true);
    expect(await isAdmin(ctx, owner)).toBe(true);
    expect((await claimAdmin(ctx, u2!["id"] as string, "correct-horse")).ok).toBe(false);
    expect(await isAdmin(ctx, u2!["id"] as string)).toBe(false);
  });

  it("Meta webhook: verifies the handshake and signatures, and ingests WhatsApp messages", async () => {
    env["META_VERIFY_TOKEN"] = "verify-me";
    env["META_APP_SECRET"] = "app-secret";
    const ok = verifyMetaSubscription(
      env,
      new URL(
        "https://x/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42",
      ),
    );
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("42");
    expect(
      verifyMetaSubscription(
        env,
        new URL("https://x/?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1"),
      ).status,
    ).toBe(403);
    const payload = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ wa_id: "27831112222", profile: { name: "Sipho Auto" } }],
                messages: [
                  {
                    from: "27831112222",
                    id: "wamid.1",
                    timestamp: String(Math.floor(NOW.getTime() / 1000)),
                    type: "text",
                    text: { body: "Hi, can I see examples of your work?" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect((await handleMetaEvent(ctx, payload, "sha256=deadbeef")).status).toBe(401);
    const sig = `sha256=${createHmac("sha256", "app-secret").update(payload).digest("hex")}`;
    expect((await handleMetaEvent(ctx, payload, sig)).status).toBe(200);
    expect((await handleMetaEvent(ctx, payload, sig)).status).toBe(200); // retries are idempotent
    const [lead] = await db.sql`select * from leads where whatsapp = '27831112222'`;
    expect(lead!["business_name"]).toBe("Sipho Auto");
    expect(lead!["contact_consent"]).toBe("granted");
    expect(await db.sql`select id from messages where external_id = 'wamid.1'`).toHaveLength(1);
    const jj = await db.sql`select intent from messages where external_id = 'wamid.1'`;
    expect(jj[0]!["intent"]).toBeTruthy(); // JJ handled it right away
  });

  it("owner approval of a drafted quote sends it on the existing conversation", async () => {
    const [u] = await db.sql`select id from auth.users where email = 'owner@test'`;
    const [l] =
      await db.sql`insert into leads (business_name, email, dedupe_key, stage, country, recommended_price, min_price, recommended_service) values ('Naledi Dental', 'naledi@dental.test', 'email:naledi@dental.test', 'interested', 'ZA', 14000, 9500, 'business-website') returning id`;
    const leadId = l!["id"] as string;
    await db.sql`update outreach_settings set operating_mode = 'supervised'`;
    world.setAnthropic(null);
    delete env["ANTHROPIC_API_KEY"];
    const id = await ingestInbound(ctx, {
      channel: "email",
      from: "naledi@dental.test",
      name: "Naledi",
      externalId: "in-q",
      threadId: "t-n",
      subject: "Website",
      body: "Please send me a quote",
      at: NOW.toISOString(),
    });
    await jjHandleInbound(ctx, { messageId: id! });
    const [appr] =
      await db.sql`select id, kind from approvals where lead_id = ${leadId} and status = 'pending'`;
    expect(appr!["kind"]).toBe("quote");
    const before = world.sent().length;
    const res = await decideApproval(ctx, u!["id"] as string, {
      approvalId: appr!["id"] as string,
      decision: "approve",
    });
    expect(res).toMatch(/approved and sent/);
    expect(world.sent().length).toBe(before + 1);
    expect((await getLead(ctx, leadId)).stage).toBe("negotiating");
    expect(
      await decideApproval(ctx, u!["id"] as string, {
        approvalId: appr!["id"] as string,
        decision: "approve",
      }),
    ).toMatch(/Already/);
  });

  it("recording full payment marks the deal won", async () => {
    const [u] = await db.sql`select id from auth.users where email = 'owner@test'`;
    const [q] =
      await db.sql`select q.id, q.total, q.lead_id from quotes q join leads l on l.id = q.lead_id where l.business_name = 'Naledi Dental'`;
    const number = await jonesCreateInvoice(ctx, { quoteId: q!["id"] as string });
    const [inv] = await db.sql`select id from invoices where number = ${number}`;
    expect(
      await recordPayment(ctx, u!["id"] as string, {
        invoiceId: inv!["id"] as string,
        amount: 1000,
        method: "EFT",
      }),
    ).toMatch(/partially paid/);
    expect(
      await recordPayment(ctx, u!["id"] as string, {
        invoiceId: inv!["id"] as string,
        amount: Number(q!["total"]) - 1000,
        method: "EFT",
      }),
    ).toMatch(/paid/);
    const lead = await getLead(ctx, q!["lead_id"] as string);
    expect(lead.stage).toBe("won");
    expect(Number(lead.actual_value)).toBe(Number(q!["total"]));
  });

  it("website enquiries convert to leads once, with consent recorded", async () => {
    const [e] =
      await db.sql`insert into enquiries (reference, full_name, business_name, email, whatsapp, service, description, privacy_consent, dedupe_key) values ('WC-TEST1', 'Lindiwe K', 'Lindiwe Bakery', 'lindiwe@bakery.test', '+27 71 555 0000', 'Small Business Website', 'Need a site', true, 'k1') returning id`;
    const first = await convertEnquiry(ctx, e!["id"] as string);
    expect(first.created).toBe(true);
    const again = await convertEnquiry(ctx, e!["id"] as string);
    expect(again).toEqual({ leadId: first.leadId, created: false });
    const lead = await getLead(ctx, first.leadId);
    expect(lead.contact_consent).toBe("granted");
    expect(lead.source).toBe("enquiry");
  });
});
