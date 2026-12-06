/**
 * Renders every Command Centre page with the browser Supabase client and the server functions
 * mocked, to catch runtime errors and check the key owner interactions.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LEAD_ID = "11111111-1111-4111-8111-111111111111";
const now = new Date().toISOString();
const fixtures: Record<string, Record<string, unknown>[]> = {
  outreach_settings: [
    {
      id: 1,
      operating_mode: "supervised",
      agents_active: true,
      target_countries: ["ZA"],
      fx_rates: { ZAR: 1, USD: 18, AED: 4.9 },
      target_cities: ["Pretoria"],
      industries: ["plumbers"],
      services_to_promote: ["business-website"],
      daily_lead_target: 20,
      daily_outreach_limit: 10,
      preferred_channels: ["email"],
      min_lead_score: 55,
      followup_interval_days: 4,
      max_followups: 2,
      max_discount_pct: 10,
      high_value_threshold: 30000,
      min_margin_pct: 35,
      hourly_cost: 250,
      currency: "ZAR",
      ai_model: "claude-opus-5-5",
      sender_name: "Wisdom",
      owner_email: null,
      business_address: null,
      payment_instructions: null,
      website_url: null,
      quiet_hours_start: 18,
      quiet_hours_end: 8,
      timezone: "Africa/Johannesburg",
      updated_at: now,
    },
  ],
  leads: [
    {
      id: LEAD_ID,
      business_name: "Thabo's Plumbing",
      industry: "Plumber",
      city: "Pretoria",
      country: "ZA",
      currency: "ZAR",
      stage: "contacted",
      lead_score: 80,
      email: "info@thabo.test",
      phone: "012 345 6789",
      website_status: "outdated",
      recommended_price: 16000,
      min_price: 12000,
      estimated_cost: 8000,
      expected_profit: 8000,
      price_confidence: 70,
      price_reason: "Because",
      estimated_value: 16000,
      needs_human: true,
      opted_out: false,
      source: "google_places",
      contact_consent: "requested",
      assigned_agent: "JJ",
      research_notes: "Notes",
      updated_at: now,
      created_at: now,
      last_contacted_at: now,
      next_followup_at: null,
    },
  ],
  messages: [
    {
      id: "m1",
      conversation_id: "c1",
      lead_id: LEAD_ID,
      direction: "outbound",
      channel: "email",
      subject: "Hello",
      body: "First message",
      status: "sent",
      agent: "AXL",
      kind: "first_touch",
      intent: null,
      error: null,
      created_at: now,
      sent_at: now,
    },
    {
      id: "m2",
      conversation_id: "c1",
      lead_id: LEAD_ID,
      direction: "inbound",
      channel: "email",
      subject: "Re",
      body: "How much?",
      status: "received",
      agent: null,
      kind: "inbound",
      intent: "question_price",
      error: null,
      created_at: now,
      sent_at: null,
    },
  ],
  approvals: [
    {
      id: "22222222-2222-4222-8222-222222222222",
      kind: "send_message",
      title: "AXL → Thabo",
      reason: "Supervised mode",
      payload: {},
      status: "pending",
      created_at: now,
      lead_id: LEAD_ID,
      message_id: "m3",
      lead: {
        id: LEAD_ID,
        business_name: "Thabo's Plumbing",
        stage: "contacted",
        recommended_price: 16000,
        min_price: 12000,
      },
      message: {
        id: "m3",
        channel: "email",
        kind: "reply",
        subject: "Re: price",
        body: "It is about R16 000.",
        agent: "JJ",
        status: "pending_approval",
      },
    },
  ],
  quotes: [
    {
      id: "33333333-3333-4333-8333-333333333333",
      number: "Q-2612-0001",
      lead_id: LEAD_ID,
      items: [{ description: "Business Website", quantity: 1, unit_price: 16000 }],
      total: 16000,
      currency: "ZAR",
      status: "sent",
      created_at: now,
      lead: { id: LEAD_ID, business_name: "Thabo's Plumbing" },
    },
  ],
  invoices: [
    {
      id: "44444444-4444-4444-8444-444444444444",
      number: "INV-2612-0001",
      lead_id: LEAD_ID,
      quote_id: null,
      items: [{ description: "Business Website", unit_price: 16000 }],
      total: 16000,
      amount_paid: 0,
      currency: "ZAR",
      status: "issued",
      due_date: "2099-01-01",
      created_at: now,
      lead: { id: LEAD_ID, business_name: "Thabo's Plumbing" },
    },
  ],
  notifications: [
    {
      id: "n1",
      kind: "escalation",
      priority: "high",
      title: "Thabo needs you",
      body: "Legal language",
      lead_id: LEAD_ID,
      read_at: null,
      created_at: now,
    },
  ],
  agent_activity: [
    {
      id: 1,
      agent: "ZOE",
      action: "researched",
      summary: "Thabo's Plumbing: score 80",
      level: "info",
      lead_id: LEAD_ID,
      created_at: now,
    },
  ],
  agent_strategies: [
    {
      id: "55555555-5555-4555-8555-555555555555",
      agent: "AXL",
      title: "Shorter messages",
      guidance: "Keep it short",
      rationale: "Low replies",
      status: "proposed",
      created_at: now,
    },
  ],
  jobs: [
    {
      id: "j1",
      type: "zoe_research",
      status: "dead",
      attempts: 4,
      max_attempts: 4,
      last_error: "boom",
      run_at: now,
      created_at: now,
    },
  ],
  api_usage: [
    {
      provider: "anthropic",
      agent: "JJ",
      operation: "reply",
      input_tokens: 100,
      output_tokens: 20,
      cost_usd: 0.001,
      ok: true,
      error: null,
      created_at: now,
    },
  ],
  integration_status: [],
  enquiries: [
    {
      id: "66666666-6666-4666-8666-666666666666",
      reference: "WC-1",
      full_name: "Lindiwe",
      business_name: "Lindiwe Bakery",
      email: "a@test",
      whatsapp: "+27",
      service: "Small Business Website",
      package: null,
      budget: null,
      desired_date: null,
      description: "Need a site",
      status: "new",
      created_at: now,
    },
  ],
  pricing_rules: [
    {
      service_slug: "business-website",
      label: "Business Website Development",
      base_price: 14000,
      min_price: 9500,
      est_hours: 32,
      active: true,
    },
  ],
  market_prices: [
    {
      country: "US",
      service_slug: "business-website",
      currency: "USD",
      base_price: 3500,
      min_price: 2400,
      updated_at: now,
    },
    {
      country: "AE",
      service_slug: "business-website",
      currency: "AED",
      base_price: 12000,
      min_price: 8500,
      updated_at: now,
    },
  ],
  tasks: [
    {
      id: "77777777-7777-4777-8777-777777777777",
      title: "Call Thabo about the quote",
      details: "He asked about price",
      status: "todo",
      priority: "high",
      assignee: "u1",
      source: "planner",
      lead_id: LEAD_ID,
      due_at: null,
      created_at: now,
    },
  ],
  conversations: [
    {
      id: "c1",
      channel: "email",
      contact_address: "info@thabo.test",
      status: "needs_human",
      last_inbound_at: now,
      last_message_at: now,
      lead_id: LEAD_ID,
      lead: {
        id: LEAD_ID,
        business_name: "Thabo's Plumbing",
        stage: "contacted",
        needs_human: true,
      },
    },
  ],
  zoe_operations: [
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      title: "Find construction companies in Johannesburg",
      command: "Find construction companies in Johannesburg",
      module: "leads",
      priority: "normal",
      status: "queued",
      assigned_to: "ZOE",
      assignee: null,
      created_by: "u1",
      result: "The search is waiting for your approval. It has not run.",
      error: null,
      tools_used: [],
      pending_actions: [
        {
          tool: "find_new_leads",
          area: "approve",
          label: "Search Google Places for construction companies (paid API)",
        },
      ],
      needs_approval: true,
      feedback: null,
      created_at: now,
      started_at: now,
      completed_at: null,
    },
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      title: "Rank the Pretoria leads by potential",
      command: "Rank the Pretoria leads by potential",
      module: "leads",
      priority: "high",
      status: "completed",
      assigned_to: "ZOE",
      assignee: null,
      created_by: "u1",
      result: "Thabo's Plumbing ranks first (80).",
      error: null,
      tools_used: ["rank_leads"],
      pending_actions: [],
      needs_approval: false,
      feedback: null,
      created_at: now,
      started_at: now,
      completed_at: now,
    },
  ],
  zoe_events: [
    {
      id: 3,
      operation_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      kind: "completed",
      text: "Operation completed",
      created_at: now,
    },
    {
      id: 2,
      operation_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      kind: "tool",
      text: "Ranking leads by client potential",
      created_at: now,
    },
    {
      id: 1,
      operation_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      kind: "created",
      text: "Instruction from Wisdom, routed to Lead Intelligence",
      created_at: now,
    },
  ],
  zoe_memory: [
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
      category: "outreach",
      content: "Construction firms reply to short emails",
      status: "approved",
      proposed_by: "person",
      created_at: now,
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
      category: "conversion",
      content: "Always show the lead's city in rankings",
      status: "proposed",
      proposed_by: "ZOE",
      created_at: now,
    },
  ],
};
const updates: { table: string; patch: unknown }[] = [];

function builder(table: string) {
  let single = false;
  let head = false;
  const b: Record<string, unknown> = {};
  const chain = () => b;
  for (const m of ["eq", "in", "is", "order", "limit", "not", "gte", "lte", "neq"]) b[m] = chain;
  b["select"] = (_c?: string, o?: { head?: boolean }) => ((head = !!o?.head), b);
  b["single"] = () => ((single = true), b);
  b["maybeSingle"] = () => ((single = true), b);
  b["update"] = (patch: unknown) => (updates.push({ table, patch }), b);
  b["insert"] = (patch: unknown) => (updates.push({ table, patch }), b);
  b["delete"] = chain;
  b["then"] = (ok: (v: unknown) => unknown) => {
    const rows = fixtures[table] ?? [];
    return Promise.resolve(
      ok({
        data: head ? null : single ? (rows[0] ?? null) : rows,
        error: null,
        count: rows.length,
      }),
    );
  };
  return b;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => builder(t),
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "u1", email: "owner@test" }, access_token: "t" } },
      }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signOut: async () => ({}),
    },
  },
}));

const fns = vi.hoisted(() => ({
  whoAmI: vi.fn(async () => ({
    userId: "u1",
    position: "owner",
    isAdmin: true,
    adminExists: true,
    displayName: "Wisdom",
    email: "owner@test",
    invite: null,
  })),
  joinTeam: vi.fn(),
  getTeam: vi.fn(async () => ({
    members: [
      {
        user_id: "u2",
        email: "sam@test",
        display_name: "Sam",
        position: "sales",
        active: true,
        created_at: now,
      },
    ],
    invites: [],
    directory: [
      { userId: "u1", name: "Wisdom", position: "owner" },
      { userId: "u2", name: "Sam", position: "sales" },
    ],
    canManage: true,
  })),
  inviteMember: vi.fn(async () => "Invite saved for lee@test"),
  updateMember: vi.fn(async () => "Updated"),
  cancelInvite: vi.fn(async () => "Invite cancelled"),
  getAssistant: vi.fn(async () => ({ profile: null, history: [], aiReady: true })),
  nameAssistant: vi.fn(async () => "Saved"),
  askAssistant: vi.fn(async () => ({
    ok: true,
    reply: "**Start here:** call Thabo today.\n- Send the quote",
    tools: [],
  })),
  clearAssistantChat: vi.fn(async () => "Cleared"),
  getGoal: vi.fn(async () => ({ goal: null, plan: null })),
  setGoal: vi.fn(async () => "Goal saved"),
  goalToTasks: vi.fn(async () => "Added 3 tasks"),
  getGmailConnection: vi.fn(async () => ({ account: null, viaSecrets: false })),
  startGmailConnect: vi.fn(async () => ({ ok: false, message: "Add GMAIL_CLIENT_ID first." })),
  disconnectGmail: vi.fn(),
  claimAdmin: vi.fn(),
  getDashboard: vi.fn(async () => ({
    kpis: {
      leadsFoundToday: 3,
      leadsTotal: 10,
      qualified: 2,
      contacted: 4,
      replied: 1,
      interested: 1,
      negotiating: 1,
      won: 1,
      lost: 0,
      pendingApprovals: 1,
      messagesSentToday: 2,
      replyRate: 25,
      conversionRate: 10,
      pipelineValue: 50000,
      revenueWon: 16000,
      revenueCollected: 8000,
      outstanding: 8000,
      aiCostMonthUsd: 1.23,
      failedJobs: 1,
      currency: "ZAR",
    },
    agents: ["DOOM", "ZOE", "AXL", "JJ", "JONES"].map((agent) => ({
      agent,
      actions7d: 3,
      errors7d: 0,
      metric: "3 things",
      detail: "detail",
    })),
  })),
  getIntegrations: vi.fn(async () => [
    {
      id: "gmail",
      label: "Gmail",
      configured: false,
      needs: ["GMAIL_CLIENT_ID"],
      note: "note",
      lastStatus: null,
      lastDetail: null,
      checkedAt: null,
    },
  ]),
  testIntegration: vi.fn(),
  runAgent: vi.fn(async () => ({ ok: true, message: "planned" })),
  decideApproval: vi.fn(async () => "Approved and sent"),
  sendManualMessage: vi.fn(async () => "Sent"),
  recordPayment: vi.fn(async () => "Invoice INV is now paid"),
  invoiceFromQuote: vi.fn(async () => "INV-1"),
  decideStrategy: vi.fn(async () => "Activated"),
  convertEnquiry: vi.fn(async () => ({ leadId: LEAD_ID, created: true })),
}));
vi.mock("@/lib/outreach/admin.functions", () => fns);

const zoeFns = vi.hoisted(() => ({
  getZoeOverview: vi.fn(async () => ({
    kpis: {
      leadsTotal: 10,
      qualified: 2,
      contacted: 4,
      replied: 1,
      interested: 1,
      negotiating: 1,
      won: 1,
      pendingApprovals: 1,
      messagesSentToday: 2,
      replyRate: 25,
      pipelineValue: 50000,
      failedJobs: 0,
      currency: "ZAR",
    },
    leadsResearched: 7,
    leadsResearchedWeek: 3,
    insights: {
      leadSources: [{ key: "google_places", total: 6, hits: 1, rate: 17, replied: 2 }],
      channels: [{ key: "email", total: 8, hits: 2, rate: 25 }],
      approaches: [],
      conversion: [],
      team: [{ name: "Wisdom", open: 1, done30d: 4 }],
      zoe: { completed: 1, failed: 0, successRate: 100 },
      basis: { leads: 10, messagesSent: 8, contacted: 5 },
    },
    people: [{ userId: "u1", name: "Wisdom" }],
    connections: { ai: true, places: false, gmail: false },
    me: { name: "Wisdom", position: "owner" },
  })),
  zoeCommand: vi.fn(async () => ({
    ok: true,
    operationId: "x",
    status: "completed",
    message: "Done.",
  })),
  zoeDecide: vi.fn(async () => ({ ok: true, message: "Approved and run" })),
  zoeFeedback: vi.fn(async () => ({ ok: true, message: "Thanks, feedback saved" })),
  zoeAddMemory: vi.fn(async () => ({ ok: true, message: "Lesson saved and active" })),
  zoeDecideMemory: vi.fn(async () => ({ ok: true, message: "Lesson approved" })),
}));
vi.mock("@/lib/outreach/zoe.functions", () => zoeFns);

import { Route as Layout } from "./route";
import { Route as Dash } from "./index";
import { Route as Approvals } from "./approvals";
import { Route as Inbox } from "./inbox";
import { Route as LeadsIdx } from "./leads/index";
import { Route as LeadId } from "./leads/$id";
import { Route as Finance } from "./finance";
import { Route as Agents } from "./agents";
import { Route as Enquiries } from "./enquiries";
import { Route as Notifs } from "./notifications";
import { Route as Settings } from "./settings";
import { Route as Assistant } from "./assistant";
import { Route as Tasks } from "./tasks";
import { Route as Team } from "./team";
import { Route as Zoe } from "./zoe";

function renderAt(path: string) {
  const root = createRootRoute({ component: Outlet });
  const admin = createRoute({
    getParentRoute: () => root,
    path: "/admin",
    component: Layout.options.component!,
  });
  const child = (p: string, r: { options: { component?: unknown } }) =>
    createRoute({
      getParentRoute: () => admin,
      path: p,
      component: r.options.component as () => React.ReactNode,
    });
  const tree = root.addChildren([
    admin.addChildren([
      child("/", Dash),
      child("approvals", Approvals),
      child("inbox", Inbox),
      child("leads/", LeadsIdx),
      child("leads/$id", LeadId),
      child("finance", Finance),
      child("agents", Agents),
      child("enquiries", Enquiries),
      child("notifications", Notifs),
      child("settings", Settings),
      child("assistant", Assistant),
      child("tasks", Tasks),
      child("team", Team),
      child("zoe", Zoe),
    ]),
  ]);
  const router = createRouter({
    routeTree: tree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  updates.length = 0;
  vi.clearAllMocks();
  fns.getAssistant.mockResolvedValue({ profile: null, history: [], aiReady: true });
});
afterEach(cleanup);

describe("Command Centre pages", () => {
  const pages: [string, RegExp][] = [
    ["/admin", /Live agent activity/],
    ["/admin/approvals", /Why:/],
    ["/admin/inbox", /All conversations/],
    ["/admin/leads", /every field is editable/],
    [`/admin/leads/${LEAD_ID}`, /Pricing \(JONES\)/],
    ["/admin/finance", /INV-2612-0001/],
    ["/admin/agents", /Strategy proposals/],
    ["/admin/enquiries", /Lindiwe Bakery/],
    ["/admin/notifications", /Thabo needs you/],
    ["/admin/settings", /Approved price list/],
    ["/admin/settings", /UAE and USA prices/],
    ["/admin/settings", /Sign in with Google/],
    ["/admin", /Set a profit goal/],
    ["/admin/assistant", /Meet your personal AI/],
    ["/admin/tasks", /Call Thabo about the quote/],
    ["/admin/team", /Invite a co-worker/],
    ["/admin/zoe", /Command centre/],
    ["/admin/zoe", /Intelligence modules/],
    ["/admin/zoe", /Construction firms reply to short emails/],
  ];
  for (const [path, text] of pages) {
    it(`renders ${path} (${text.source})`, async () => {
      renderAt(path);
      expect(await screen.findByText(text, {}, { timeout: 4000 })).toBeTruthy();
    });
  }

  it("approving a message sends the owner's edits", async () => {
    renderAt("/admin/approvals");
    const box = await screen.findByDisplayValue("It is about R16 000.");
    fireEvent.change(box, { target: { value: "It is around R16 000 for the full site." } });
    await act(async () => fireEvent.click(screen.getByText("Save edits & send")));
    await waitFor(() => expect(fns.decideApproval).toHaveBeenCalled());
    expect(fns.decideApproval.mock.calls[0]).toEqual([
      {
        data: expect.objectContaining({
          approvalId: "22222222-2222-4222-8222-222222222222",
          decision: "approve",
          editedBody: "It is around R16 000 for the full site.",
        }),
      },
    ]);
    expect(await screen.findByText("Approved and sent")).toBeTruthy();
  });

  it("settings save parses comma lists and upper-cases countries", async () => {
    renderAt("/admin/settings");
    const cities = await screen.findByDisplayValue("Pretoria");
    fireEvent.change(cities, { target: { value: "Pretoria,  Cape Town ," } });
    fireEvent.click(screen.getByRole("button", { name: "United Arab Emirates" }));
    fireEvent.click(screen.getByRole("button", { name: "United States" }));
    await act(async () => fireEvent.click(screen.getByText("Save settings")));
    await waitFor(() => expect(updates.find((u) => u.table === "outreach_settings")).toBeTruthy());
    const patch = updates.find((u) => u.table === "outreach_settings")!.patch as Record<
      string,
      unknown
    >;
    expect(patch["target_cities"]).toEqual(["Pretoria", "Cape Town"]);
    expect(patch["target_countries"]).toEqual(["ZA", "AE", "US"]);
    expect(patch).not.toHaveProperty("id");
  });

  it("dashboard 'Run agents now' asks DOOM to plan", async () => {
    renderAt("/admin");
    await screen.findByText(/Live agent activity/, {}, { timeout: 4000 });
    await act(async () =>
      fireEvent.click(
        await screen.findByRole("button", { name: /Run agents now/ }, { timeout: 4000 }),
      ),
    );
    await waitFor(() => expect(fns.runAgent).toHaveBeenCalledWith({ data: { action: "plan" } }));
  });

  it("names the personal AI, then chats with it", async () => {
    fns.getAssistant
      .mockResolvedValueOnce({ profile: null, history: [], aiReady: true })
      .mockResolvedValue({
        profile: { name: "Nova", personality: "friendly" },
        history: [],
        aiReady: true,
      } as never);
    renderAt("/admin/assistant");
    fireEvent.change(await screen.findByPlaceholderText("e.g. Nova", {}, { timeout: 4000 }), {
      target: { value: "Nova" },
    });
    fireEvent.click(screen.getByText("Friendly"));
    await act(async () => fireEvent.click(screen.getByText(/Create Nova/)));
    expect(fns.nameAssistant).toHaveBeenCalledWith({
      data: { name: "Nova", personality: "friendly" },
    });
    const box = await screen.findByPlaceholderText("Ask Nova…", {}, { timeout: 4000 });
    fireEvent.change(box, { target: { value: "What should I do today?" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send" })));
    expect(fns.askAssistant).toHaveBeenCalledWith({ data: { text: "What should I do today?" } });
    expect(await screen.findByText("Start here:")).toBeTruthy();
    expect(screen.getByText("Send the quote")).toBeTruthy();
  });

  it("warns honestly when the AI key is missing", async () => {
    fns.getAssistant.mockResolvedValue({
      profile: { name: "Nova", personality: "direct" },
      history: [],
      aiReady: false,
    } as never);
    renderAt("/admin/assistant");
    expect(await screen.findByText(/needs the Claude API key/, {}, { timeout: 4000 })).toBeTruthy();
  });

  it("invites a co-worker with a position", async () => {
    renderAt("/admin/team");
    const email = await screen.findByLabelText("Their email");
    fireEvent.change(email, { target: { value: "lee@test" } });
    fireEvent.change(screen.getByLabelText("Position"), { target: { value: "finance" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Invite$/ })));
    expect(fns.inviteMember).toHaveBeenCalledWith({
      data: { email: "lee@test", position: "finance" },
    });
    expect(await screen.findByText(/Send them this message/)).toBeTruthy();
  });

  it("sets the $3,000 by Monday goal", async () => {
    renderAt("/admin");
    const save = await screen.findByText("Save goal", {}, { timeout: 4000 });
    await act(async () => fireEvent.click(save));
    await waitFor(() => expect(fns.setGoal).toHaveBeenCalled());
    const data = (fns.setGoal.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0]
      .data;
    expect(data).toMatchObject({ target: 3000, currency: "USD", title: "$3,000 profit by Monday" });
    expect(new Date(String(data["deadline"])).getUTCDay()).toBe(1);
  });

  it("adds a task for myself", async () => {
    renderAt("/admin/tasks");
    const add = await screen.findByRole("button", { name: "Add task" }, { timeout: 4000 });
    await act(async () => fireEvent.click(add));
    fireEvent.change(screen.getByLabelText("What needs doing?"), {
      target: { value: "Email Dubai leads" },
    });
    await act(async () => fireEvent.click(screen.getByText("Save task")));
    const ins = updates.find((u) => u.table === "tasks")!.patch as Record<string, unknown>;
    expect(ins).toMatchObject({ title: "Email Dubai leads", assignee: "u1", created_by: "u1" });
  });

  it("Connect Gmail explains missing Google credentials instead of pretending", async () => {
    renderAt("/admin/settings");
    const connect = await screen.findByRole("button", { name: "Connect Gmail" }, { timeout: 4000 });
    await act(async () => fireEvent.click(connect));
    expect(await screen.findByText("Add GMAIL_CLIENT_ID first.")).toBeTruthy();
  });

  it("Z.O.E shows live figures, runs an instruction, and approves a held action", async () => {
    renderAt("/admin/zoe");
    expect(await screen.findByText("R50 000", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText("Z.O.E command")).toBeTruthy(); // in the menu
    expect(
      screen.getAllByText(/Waiting for approval — nothing below has run/).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("Thabo's Plumbing ranks first (80).")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Instruction for Z.O.E"), {
      target: { value: "Generate a weekly performance report" },
    });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Run/ })));
    expect(zoeFns.zoeCommand).toHaveBeenCalledWith({
      data: { text: "Generate a weekly performance report" },
    });

    await act(async () =>
      fireEvent.click(screen.getAllByRole("button", { name: /Approve & run/ })[0]!),
    );
    expect(zoeFns.zoeDecide).toHaveBeenCalledWith({
      data: { operationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", decision: "approve" },
    });
    expect(await screen.findByText("Approved and run")).toBeTruthy();
  });

  it("Z.O.E task cards open the full task with its execution history", async () => {
    renderAt("/admin/zoe");
    const card = await screen.findByRole(
      "button",
      { name: /Rank the Pretoria leads by potential/ },
      { timeout: 4000 },
    );
    fireEvent.click(card);
    expect(await screen.findByText("Execution history")).toBeTruthy();
    expect(screen.getAllByText("Ranking leads by client potential").length).toBeGreaterThan(0);
    expect(screen.getByText("Requested by")).toBeTruthy();
  });

  it("Z.O.E memory: approving a proposed lesson goes through the server", async () => {
    renderAt("/admin/zoe");
    await screen.findByText(/Always show the lead's city in rankings/, {}, { timeout: 4000 });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Approve" })));
    expect(zoeFns.zoeDecideMemory).toHaveBeenCalledWith({
      data: { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2", decision: "approve" },
    });
  });
});
