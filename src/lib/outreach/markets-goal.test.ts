// @vitest-environment node
import { describe, expect, it } from "vitest";
import { convert, currencyFor, fxRate, money, timezoneFor } from "./markets";
import { recommendPrice } from "./pricing";
import {
  allowedFollowups,
  checkContent,
  complianceProfile,
  extractAmounts,
  legalFooter,
  withFooter,
} from "./policy";
import { normalizePhone } from "./normalize";
import { nextMonday, planGoal, type GoalInput } from "./goal";

const FX = { ZAR: 1, USD: 18, AED: 4.9 };

describe("markets", () => {
  it("formats money per currency", () => {
    expect(money(3500, "USD")).toBe("$3,500");
    expect(money(12000, "AED")).toBe("AED 12,000");
    expect(money(16100, "ZAR")).toMatch(/^R16.100$/);
    expect(money(null, "USD")).toBe("—");
  });
  it("converts through the base currency", () => {
    expect(fxRate(FX, "USD", "ZAR")).toBe(18);
    expect(convert(100, "USD", "ZAR", FX, "ZAR")).toBe(1800);
    expect(convert(1800, "ZAR", "USD", FX, "ZAR")).toBe(100);
    expect(Math.round(convert(3500, "USD", "AED", FX, "ZAR"))).toBe(12857);
  });
  it("knows each market's currency and the client's local time zone", () => {
    expect(currencyFor("US", "ZAR")).toBe("USD");
    expect(currencyFor("ae", "ZAR")).toBe("AED");
    expect(currencyFor("FR", "ZAR")).toBe("ZAR");
    expect(timezoneFor("AE", "Dubai", "Africa/Johannesburg")).toBe("Asia/Dubai");
    expect(timezoneFor("US", "Los Angeles", "Africa/Johannesburg")).toBe("America/Los_Angeles");
    expect(timezoneFor("US", "Miami", "Africa/Johannesburg")).toBe("America/New_York");
    expect(timezoneFor(null, null, "Africa/Johannesburg")).toBe("Africa/Johannesburg");
  });
  it("normalises US and UAE phone numbers", () => {
    expect(normalizePhone("(212) 555-0147", "US")).toBe("12125550147");
    expect(normalizePhone("050 123 4567", "AE")).toBe("971501234567");
  });
});

describe("pricing in other currencies", () => {
  it("converts the owner's hourly cost into the market currency", () => {
    const p = recommendPrice({
      rule: {
        service_slug: "business-website",
        label: "Business Website Development",
        base_price: 3500,
        min_price: 2400,
        est_hours: 32,
      },
      googleReviews: 120,
      city: "Miami",
      country: "US",
      websiteStatus: "outdated",
      hourlyCost: 250,
      minMarginPct: 35,
      currency: "USD",
      fxToBase: 18,
      metros: ["miami"],
    });
    expect(p.currency).toBe("USD");
    expect(p.estimatedCost).toBe(500); // 36.8h × R250 ÷ 18 ≈ $511 → $500
    expect(p.recommended).toBe(4150); // +10% established, +8% metro
    expect(p.expectedProfit).toBe(3650);
    expect(p.reason).toContain("$3,500");
    expect(p.reason).toContain("metro market");
  });
});

describe("US and UAE compliance", () => {
  it("treats the UAE as consent-first and the US as standard", () => {
    expect(complianceProfile("AE")).toBe("consent_first");
    expect(allowedFollowups("AE", 2, false)).toBe(0);
    expect(complianceProfile("US")).toBe("standard");
    expect(allowedFollowups("US", 2, false)).toBe(2);
  });
  it("requires a postal address on US marketing email (CAN-SPAM)", () => {
    const missing = legalFooter({
      country: "US",
      channel: "email",
      kind: "first_touch",
      businessAddress: "",
    });
    expect(missing.ok).toBe(false);
    const ok = legalFooter({
      country: "US",
      channel: "email",
      kind: "followup",
      businessAddress: "1 Main Rd\nPretoria 0002",
    });
    expect(ok).toEqual({ ok: true, footer: "WisdomCorp · 1 Main Rd, Pretoria 0002" });
    expect(
      legalFooter({ country: "US", channel: "email", kind: "reply", businessAddress: null }),
    ).toEqual({
      ok: true,
      footer: null,
    });
    expect(withFooter("Hi", "WisdomCorp · X")).toBe("Hi\n\nWisdomCorp · X");
    expect(withFooter("Hi\n\nWisdomCorp · X", "WisdomCorp · X")).toBe("Hi\n\nWisdomCorp · X");
  });
  it("reads dollar and dirham amounts for the price-floor check", () => {
    expect(extractAmounts("We can do $2,000 or USD 1800, AED 5,500 or US$900")).toEqual([
      2000, 1800, 5500, 900,
    ]);
    expect(extractAmounts("Open 24/7 in the US 2024")).toEqual([]);
    const c = checkContent("How about $1,500 for the lot?", {
      kind: "reply",
      priceFloor: 2900,
      currency: "USD",
    });
    expect(c.belowFloor).toBe(true);
    expect(c.issues.join()).toContain("$2,900");
  });
});

describe("profit goal planner", () => {
  const now = new Date("2026-12-03T10:00:00Z");
  const base: GoalInput = {
    goal: {
      target: 3000,
      currency: "USD",
      startsAt: "2026-12-03T00:00:00Z",
      deadline: "2026-12-07T15:00:00Z",
    },
    now,
    base: "ZAR",
    fx: FX,
    leads: [],
    invoices: [],
    payments: [],
    pendingApprovals: 0,
    newEnquiries: 0,
    history: { contacted: 0, replied: 0, won: 0 },
    dailyOutreachLimit: 10,
    marketDeals: [
      {
        country: "ZA",
        label: "South Africa",
        service: "Business Website",
        price: 14000,
        profit: 6000,
        currency: "ZAR",
      },
      {
        country: "US",
        label: "United States",
        service: "Business Website",
        price: 3500,
        profit: 3050,
        currency: "USD",
      },
      {
        country: "AE",
        label: "United Arab Emirates",
        service: "Business Website",
        price: 12000,
        profit: 10370,
        currency: "AED",
      },
    ],
  };

  it("is honest when the pipeline is empty: unlikely, warm network first, US is the best market", () => {
    const p = planGoal(base);
    expect(p.feasibility).toBe("unlikely");
    expect(p.gap).toBe(3000);
    expect(p.daysLeft).toBe(4.2);
    expect(p.bestMarket?.country).toBe("US");
    expect(p.bestMarket?.dealsNeeded).toBe(1);
    expect(p.summary).toMatch(/rarely pays within a week/);
    expect(p.actions[0]!.key).toBe("warm-network");
    expect(p.cold?.fromHistory).toBe(false);
    expect(p.cold?.contactsNeeded).toBe(63); // 1 deal ÷ (8% reply × 20% close)
  });

  it("counts collected profit, weights the pipeline and ranks closing deals first", () => {
    const p = planGoal({
      ...base,
      leads: [
        {
          id: "a",
          business_name: "Miami Dental",
          stage: "negotiating",
          country: "US",
          currency: "USD",
          recommended_price: 4000,
          expected_profit: 3500,
          needs_human: false,
        },
        {
          id: "b",
          business_name: "Dubai Gym",
          stage: "interested",
          country: "AE",
          currency: "AED",
          recommended_price: 12000,
          expected_profit: 10000,
          needs_human: false,
        },
        {
          id: "c",
          business_name: "Lindiwe Bakery",
          stage: "won",
          country: "ZA",
          currency: "ZAR",
          recommended_price: 12600,
          expected_profit: 9000,
          needs_human: false,
        },
      ],
      invoices: [
        {
          id: "i1",
          number: "INV-1",
          lead_id: "c",
          total: 12600,
          amount_paid: 6300,
          currency: "ZAR",
          status: "partially_paid",
        },
      ],
      payments: [{ invoice_id: "i1", amount: 6300 }],
      pendingApprovals: 2,
    });
    // 6300 ZAR × (9000/12600) = R4,500 = $250 collected.
    expect(p.realized).toBe(250);
    // Weighted: $3,500×55% + AED 10,000 (≈$2,722)×30% + unpaid $250×80% ≈ $2,942. That barely
    // covers the $2,750 gap (a coin flip), so it is a stretch rather than on track.
    expect(p.weighted).toBe(2942);
    expect(p.feasibility).toBe("stretch");
    expect(p.actions.map((a) => a.key).slice(0, 4)).toEqual([
      "close:a",
      "quote:b",
      "warm-network",
      "collect:i1",
    ]);
    expect(p.actions.some((a) => a.key === "approvals")).toBe(true);
    expect(p.actions.some((a) => a.key === "upsell")).toBe(true);
  });

  it("reports a reached goal", () => {
    const p = planGoal({
      ...base,
      leads: [
        {
          id: "c",
          business_name: "X",
          stage: "won",
          country: "US",
          currency: "USD",
          recommended_price: 4000,
          expected_profit: 3500,
          needs_human: false,
        },
      ],
      invoices: [
        {
          id: "i",
          number: "INV-9",
          lead_id: "c",
          total: 4000,
          amount_paid: 4000,
          currency: "USD",
          status: "paid",
        },
      ],
      payments: [{ invoice_id: "i", amount: 4000 }],
    });
    expect(p.feasibility).toBe("achieved");
    expect(p.realized).toBe(3500);
    expect(p.progressPct).toBe(100);
  });

  it("only calls it on track when the expected pipeline clearly covers the gap", () => {
    const negotiating = (id: string) => ({
      id,
      business_name: id,
      stage: "negotiating",
      country: "US",
      currency: "USD",
      recommended_price: 3500,
      expected_profit: 3000,
      needs_human: false,
    });
    // Two deals: 2 × $3,000 × 55% = $3,300, only 1.1× the $3,000 gap.
    expect(planGoal({ ...base, leads: ["a", "b"].map(negotiating) }).feasibility).toBe("stretch");
    // Three deals: $4,950 expected, 1.65× the gap.
    expect(planGoal({ ...base, leads: ["a", "b", "c"].map(negotiating) }).feasibility).toBe(
      "on_track",
    );
  });

  it("defaults the deadline to next Monday 17:00 South African time", () => {
    expect(nextMonday(now).toISOString()).toBe("2026-12-07T15:00:00.000Z");
  });
});
