// @vitest-environment node
import { describe, expect, it } from "vitest";
import { leadDedupeKey, normalizeEmail, normalizePhone } from "./normalize";
import { scoreLead } from "./scoring";
import { negotiationFloor, pickService, recommendPrice } from "./pricing";
import { readMessageRules, stageForIntent } from "./intent";
import {
  checkChannel,
  checkContent,
  decideSend,
  extractAmounts,
  inQuietHours,
  withOptOut,
  allowedFollowups,
} from "./policy";

describe("normalisation & dedupe", () => {
  it("normalises SA phone numbers to E.164 digits", () => {
    expect(normalizePhone("082 123 4567", "ZA")).toBe("27821234567");
    expect(normalizePhone("+27 82-123-4567", "ZA")).toBe("27821234567");
    expect(normalizePhone("0821234567", null)).toBeNull();
    expect(normalizePhone("123", "ZA")).toBeNull();
  });
  it("normalises email", () => {
    expect(normalizeEmail("  Info@Shop.CO.ZA ")).toBe("info@shop.co.za");
    expect(normalizeEmail("not-an-email")).toBeNull();
  });
  it("collapses the same business discovered twice", () => {
    const a = leadDedupeKey({
      business_name: "Thabo's Plumbing (Pty) Ltd",
      city: "Pretoria",
      phone: "082 123 4567",
      country: "ZA",
    });
    const b = leadDedupeKey({
      business_name: "Thabos Plumbing",
      city: "pretoria",
      phone: "+27821234567",
      country: "ZA",
    });
    expect(a).toBe(b);
    expect(leadDedupeKey({ business_name: "Thabo's Plumbing (Pty) Ltd", city: "Pretoria" })).toBe(
      leadDedupeKey({ business_name: "thabos plumbing", city: "PRETORIA" }),
    );
  });
});

describe("ZOE scoring", () => {
  const base = {
    phone: "0821234567",
    email: null,
    google_rating: 4.6,
    google_reviews: 120,
    industry: "plumber",
    has_social: true,
    targetIndustries: ["plumber"],
  };
  it("rates an active business without a website highly and explains why", () => {
    const r = scoreLead({ ...base, website_status: "none" });
    expect(r.score).toBeGreaterThanOrEqual(80);
    expect(r.reasons.map((x) => x.factor)).toContain("Website need");
    expect(r.sizeEstimate).toMatch(/^Estimate:/);
  });
  it("rates a business with a good website and no contact low", () => {
    const r = scoreLead({
      ...base,
      website_status: "good",
      phone: null,
      google_reviews: 2,
      has_social: false,
      targetIndustries: [],
    });
    expect(r.score).toBeLessThan(30);
  });
  it("heavily penalises closed businesses and keeps score in 1..100", () => {
    const r = scoreLead({ ...base, website_status: "none", business_status: "CLOSED_PERMANENTLY" });
    expect(r.score).toBeLessThan(50);
    expect(
      scoreLead({
        ...base,
        website_status: "good",
        phone: null,
        google_reviews: null,
        google_rating: null,
        has_social: false,
        targetIndustries: [],
        business_status: "CLOSED_PERMANENTLY",
      }).score,
    ).toBe(1);
  });
  it("never claims verified financial data", () => {
    expect(
      scoreLead({ ...base, website_status: "none", google_reviews: null }).sizeEstimate,
    ).toMatch(/Unknown/);
  });
});

describe("JONES pricing", () => {
  const rule = {
    service_slug: "small-business-website",
    label: "Small Business Website",
    base_price: 6500,
    min_price: 4500,
    est_hours: 24,
  };
  it("never recommends below cost + margin or the approved floor", () => {
    const p = recommendPrice({
      rule,
      googleReviews: 3,
      city: "Polokwane",
      country: "ZA",
      websiteStatus: "none",
      hourlyCost: 250,
      minMarginPct: 35,
    });
    expect(p.estimatedCost).toBe(6000);
    expect(p.minimum).toBeGreaterThanOrEqual(8100);
    expect(p.recommended).toBeGreaterThanOrEqual(p.minimum);
    expect(p.expectedProfit).toBe(p.recommended - p.estimatedCost);
    expect(p.reason).toMatch(/not financial data/);
    expect(p.reason).toMatch(/below cost/); // flags an unprofitable list price instead of hiding it
  });
  it("leaves negotiation room with the seeded price list at the default hourly cost", () => {
    const seeded = { ...rule, est_hours: 14 };
    const p = recommendPrice({
      rule: seeded,
      googleReviews: 45,
      city: "Pretoria",
      country: "ZA",
      websiteStatus: "none",
      hourlyCost: 250,
      minMarginPct: 35,
    });
    expect(p.recommended).toBeGreaterThan(p.minimum);
    expect(p.reason).not.toMatch(/below cost/);
  });
  it("adjusts upward for larger metro businesses", () => {
    const small = recommendPrice({
      rule,
      googleReviews: 30,
      city: "Polokwane",
      country: "ZA",
      websiteStatus: "none",
      hourlyCost: 100,
      minMarginPct: 20,
    });
    const big = recommendPrice({
      rule,
      googleReviews: 400,
      city: "Sandton",
      country: "ZA",
      websiteStatus: "none",
      hourlyCost: 100,
      minMarginPct: 20,
    });
    expect(big.recommended).toBeGreaterThan(small.recommended);
  });
  it("chooses services by web presence within the promoted list", () => {
    const all = [
      "small-business-website",
      "business-website",
      "website-redesign",
      "maintenance",
      "landing-page",
    ];
    expect(pickService("none", [], all)).toBe("small-business-website");
    expect(pickService("outdated", [], all)).toBe("website-redesign");
    expect(pickService("none", ["business-website"], all)).toBe("business-website");
  });
  it("negotiation floor respects both discount limit and minimum price", () => {
    expect(negotiationFloor(10000, 8000, 10)).toBe(9000);
    expect(negotiationFloor(10000, 9500, 10)).toBe(9500);
  });
});

describe("intent rules", () => {
  const cases: [string, string][] = [
    ["How much do you charge for a website?", "question_price"],
    ["That's too expensive.", "objection_price"],
    ["Can I see some examples?", "request_examples"],
    ["Let's proceed.", "ready_to_buy"],
    ["STOP", "opt_out"],
    ["Please remove me from your list", "opt_out"],
    ["No thanks, we already have someone", "not_interested"],
    ["I want a refund", "dispute_refund"],
    ["My lawyer will contact you", "legal"],
    ["Please send the contract to sign", "contract"],
    ["Can you send me a quote?", "request_quote"],
    ["Sounds interesting, tell me more", "interested"],
  ];
  it.each(cases)("%s → %s", (text, intent) => {
    expect(readMessageRules(text).intent).toBe(intent);
  });
  it("marks escalations and opt-outs", () => {
    expect(readMessageRules("I want a refund").escalate).toBeTruthy();
    expect(readMessageRules("stop").optOut).toBe(true);
    expect(stageForIntent("ready_to_buy")).toBe("negotiating");
    expect(stageForIntent("opt_out")).toBe("lost");
  });
});

describe("guardrails", () => {
  const now = new Date("2026-12-03T10:00:00Z");
  it("blocks cold WhatsApp without opt-in, and Messenger/Instagram first touches", () => {
    expect(
      checkChannel({
        channel: "whatsapp",
        kind: "first_touch",
        hasAddress: true,
        consent: "unknown",
        source: "google_places",
        lastInboundAt: null,
        now,
      }).ok,
    ).toBe(false);
    expect(
      checkChannel({
        channel: "whatsapp",
        kind: "first_touch",
        hasAddress: true,
        consent: "unknown",
        source: "enquiry",
        lastInboundAt: null,
        now,
      }),
    ).toEqual({ ok: true, freeform: false });
    expect(
      checkChannel({
        channel: "instagram",
        kind: "first_touch",
        hasAddress: true,
        consent: "granted",
        source: "inbound",
        lastInboundAt: now.toISOString(),
        now,
      }).ok,
    ).toBe(false);
    expect(
      checkChannel({
        channel: "messenger",
        kind: "reply",
        hasAddress: true,
        consent: "unknown",
        source: "inbound",
        lastInboundAt: "2026-12-01T10:00:00Z",
        now,
      }).ok,
    ).toBe(false);
    expect(
      checkChannel({
        channel: "messenger",
        kind: "reply",
        hasAddress: true,
        consent: "unknown",
        source: "inbound",
        lastInboundAt: "2026-12-03T09:00:00Z",
        now,
      }).ok,
    ).toBe(true);
  });
  it("flags misleading claims, prices below floor and missing opt-out", () => {
    const c = checkContent("We guarantee first page of Google for only R2 000!", {
      kind: "first_touch",
      priceFloor: 4500,
    });
    expect(c.issues.join(" ")).toMatch(/guarantee/i);
    expect(c.issues.join(" ")).toMatch(/search rankings/);
    expect(c.belowFloor).toBe(true);
    expect(c.missingOptOut).toBe(true);
    expect(extractAmounts("R6 500 or R12,000.00 or ZAR 900")).toEqual([6500, 12000, 900]);
    expect(withOptOut("Hi", "first_touch")).toMatch(/STOP/);
    expect(withOptOut("Hi", "reply")).toBe("Hi");
  });
  const ok = { ok: true as const, freeform: true };
  const clean = { issues: [], mentionedAmounts: [], belowFloor: false, missingOptOut: false };
  const base = {
    mode: "autonomous" as const,
    kind: "reply" as const,
    agentsActive: true,
    optedOut: false,
    suppressed: false,
    channel: ok,
    content: clean,
    escalation: null,
    dealValue: 8000,
    highValueThreshold: 30000,
    dailyRemaining: 5,
    ownerApproved: false,
  };
  it("sends routine replies only in autonomous mode", () => {
    expect(decideSend(base).action).toBe("send");
    expect(decideSend({ ...base, mode: "supervised" }).action).toBe("approve");
    expect(decideSend({ ...base, mode: "manual" }).action).toBe("approve");
  });
  it("requires approval for escalations, high-value deals and exhausted limits", () => {
    expect(decideSend({ ...base, escalation: "Refund" }).action).toBe("approve");
    expect(decideSend({ ...base, dealValue: 50000 }).action).toBe("approve");
    expect(decideSend({ ...base, kind: "first_touch", dailyRemaining: 0 }).action).toBe("approve");
  });
  it("never sends to opted-out or suppressed contacts, even when approved", () => {
    expect(decideSend({ ...base, optedOut: true, ownerApproved: true }).action).toBe("block");
    expect(decideSend({ ...base, suppressed: true, ownerApproved: true }).action).toBe("block");
  });
  it("respects quiet hours across midnight and consent-first follow-up rules", () => {
    expect(inQuietHours(new Date("2026-12-03T20:00:00Z"), "Africa/Johannesburg", 18, 8)).toBe(true); // 22:00 SAST
    expect(inQuietHours(new Date("2026-12-03T10:00:00Z"), "Africa/Johannesburg", 18, 8)).toBe(
      false,
    ); // 12:00 SAST
    expect(allowedFollowups("ZA", 3, false)).toBe(0);
    expect(allowedFollowups("ZA", 3, true)).toBe(3);
    expect(allowedFollowups("US", 3, false)).toBe(3);
  });
});
