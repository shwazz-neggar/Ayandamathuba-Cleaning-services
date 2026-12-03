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
      full_name: "Ayanda",
      business_name: "Ayanda Cleaning",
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
  whoAmI: vi.fn(async () => ({ userId: "u1", isAdmin: true, adminExists: true })),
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
    ["/admin/enquiries", /Ayanda Cleaning/],
    ["/admin/notifications", /Thabo needs you/],
    ["/admin/settings", /Approved price list/],
  ];
  for (const [path, text] of pages) {
    it(`renders ${path}`, async () => {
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
    const countries = screen.getByDisplayValue("ZA");
    fireEvent.change(countries, { target: { value: "za, bw" } });
    await act(async () => fireEvent.click(screen.getByText("Save settings")));
    await waitFor(() => expect(updates.find((u) => u.table === "outreach_settings")).toBeTruthy());
    const patch = updates.find((u) => u.table === "outreach_settings")!.patch as Record<
      string,
      unknown
    >;
    expect(patch["target_cities"]).toEqual(["Pretoria", "Cape Town"]);
    expect(patch["target_countries"]).toEqual(["ZA", "BW"]);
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
});
