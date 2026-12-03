/**
 * JONES's pricing engine. Starts from the owner-approved price list, adjusts for the
 * business's estimated size, location and complexity, and never recommends below the
 * approved floor or below cost + minimum margin.
 */
import { MARKETS, money } from "./markets";
import type { PricingRule } from "./types";

export type PriceInput = {
  rule: Pick<PricingRule, "service_slug" | "label" | "base_price" | "min_price" | "est_hours">;
  googleReviews: number | null;
  city: string | null;
  country: string | null;
  websiteStatus: string;
  /** Owner's hourly cost, in the base currency. */
  hourlyCost: number;
  minMarginPct: number;
  /** Currency of the rule's prices (the lead's market). Defaults to ZAR. */
  currency?: string;
  /** Base-currency units per one unit of `currency`, to convert the hourly cost. */
  fxToBase?: number;
  /** Metro areas of the lead's market. Defaults to South Africa's. */
  metros?: string[];
};

export type PriceResult = {
  service: string;
  recommended: number;
  minimum: number;
  estimatedCost: number;
  expectedProfit: number;
  confidence: number;
  reason: string;
  currency: string;
};

const round50 = (n: number) => Math.round(n / 50) * 50;

export function recommendPrice(i: PriceInput): PriceResult {
  const notes: string[] = [];
  let mult = 1;
  let confidence = 55;

  const r = i.googleReviews;
  if (r == null) notes.push("no public size signals, using base price");
  else if (r >= 300) {
    mult += 0.25;
    confidence += 10;
    notes.push("larger established business (+25%)");
  } else if (r >= 80) {
    mult += 0.1;
    confidence += 10;
    notes.push("established business (+10%)");
  } else if (r < 15) {
    mult -= 0.1;
    confidence += 5;
    notes.push("very small business (−10%)");
  } else {
    confidence += 5;
    notes.push("typical small business");
  }

  const currency = i.currency ?? "ZAR";
  const fx = i.fxToBase && i.fxToBase > 0 ? i.fxToBase : 1;
  const metros = i.metros ?? MARKETS["ZA"]!.metros;
  const city = (i.city ?? "").toLowerCase();
  if (metros.some((m) => city.includes(m))) {
    mult += 0.08;
    notes.push("metro market (+8%)");
  }

  let hours = Number(i.rule.est_hours);
  if (i.websiteStatus === "outdated" || i.websiteStatus === "basic") {
    hours *= 1.15;
    notes.push("existing content to migrate (+15% effort)");
  }
  if (i.websiteStatus !== "unknown") confidence += 10;

  const hourly = i.hourlyCost / fx;
  const cost = round50(hours * hourly);
  const costFloor = cost * (1 + i.minMarginPct / 100);
  const minimum = round50(Math.max(Number(i.rule.min_price), costFloor));
  const adjusted = round50(Number(i.rule.base_price) * mult);
  const recommended = Math.max(adjusted, minimum);
  if (adjusted < minimum) {
    confidence -= 20;
    notes.push(
      `list price is below cost + ${i.minMarginPct}% margin, so raised to the minimum — review this service's price or hours`,
    );
  }

  return {
    service: i.rule.service_slug,
    recommended,
    minimum,
    estimatedCost: cost,
    expectedProfit: recommended - cost,
    confidence: Math.max(10, Math.min(90, confidence)),
    reason: `${i.rule.label}: base ${money(i.rule.base_price, currency)}; ${notes.join("; ")}. Est. ${hours.toFixed(0)}h at ${money(Math.round(hourly), currency)}/h. Size adjustments use public review counts, not financial data.`,
    currency,
  };
}

/** Pick the service that best fits the business's current web presence. */
export function pickService(
  websiteStatus: string,
  promoted: string[],
  available: string[],
): string | null {
  const prefs: Record<string, string[]> = {
    none: ["small-business-website", "business-website", "landing-page"],
    outdated: ["website-redesign", "business-website", "small-business-website"],
    basic: ["website-redesign", "business-website", "maintenance"],
    good: ["maintenance", "landing-page"],
    unknown: ["small-business-website", "business-website"],
  };
  const order = prefs[websiteStatus] ?? prefs["unknown"]!;
  const allowed = available.filter((s) => promoted.length === 0 || promoted.includes(s));
  return order.find((s) => allowed.includes(s)) ?? allowed[0] ?? null;
}

/** The lowest price JJ may offer without the owner's approval. */
export function negotiationFloor(
  recommended: number,
  minimum: number,
  maxDiscountPct: number,
): number {
  return Math.max(minimum, round50(recommended * (1 - maxDiscountPct / 100)));
}
