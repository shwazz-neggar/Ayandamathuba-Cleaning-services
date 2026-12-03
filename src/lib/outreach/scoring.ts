/**
 * ZOE's lead score (1–100). Deterministic and explainable so it works without an AI key
 * and so every number on screen can be traced to a reason. Size is an ESTIMATE from public
 * signals (review counts, presence) — never presented as verified revenue.
 */

export type ScoreInput = {
  website_status: string; // none | outdated | basic | good | unknown
  phone: string | null;
  email: string | null;
  google_rating: number | null;
  google_reviews: number | null;
  industry: string | null;
  has_social: boolean;
  business_status?: string | null; // OPERATIONAL | CLOSED_TEMPORARILY | ...
  targetIndustries: string[];
};

export type ScoreResult = {
  score: number;
  reasons: { factor: string; points: number; note: string }[];
  sizeEstimate: string;
};

export function sizeEstimate(reviews: number | null): string {
  if (reviews == null) return "Unknown (no public review data)";
  if (reviews >= 500) return "Estimate: established, high footfall (500+ public reviews)";
  if (reviews >= 100) return "Estimate: established local business (100–499 public reviews)";
  if (reviews >= 20) return "Estimate: small active business (20–99 public reviews)";
  return "Estimate: very small or new business (under 20 public reviews)";
}

export function scoreLead(i: ScoreInput): ScoreResult {
  const reasons: ScoreResult["reasons"] = [];
  const add = (factor: string, points: number, note: string) =>
    reasons.push({ factor, points, note });

  if (i.business_status && i.business_status !== "OPERATIONAL") {
    add("Not operating", -60, `Listed as ${i.business_status.toLowerCase().replace(/_/g, " ")}`);
  }

  // Need: the less web presence, the more a website helps.
  const need: Record<string, [number, string]> = {
    none: [40, "No website found — clear need for an online presence"],
    outdated: [30, "Website looks outdated or not mobile-friendly"],
    basic: [15, "Basic website with room to improve"],
    good: [2, "Already has a modern website"],
    unknown: [12, "Website status not yet verified"],
  };
  const [np, nn] = need[i.website_status] ?? need["unknown"]!;
  add("Website need", np, nn);

  // Reachability: we can only approach businesses with a verified contact route.
  if (i.email) add("Contactable", 15, "Public email address available");
  else if (i.phone) add("Contactable", 8, "Phone number available (no public email)");
  else add("Contactable", -20, "No public contact details");

  // Capacity to buy, estimated from public activity (not financial data).
  const r = i.google_reviews ?? 0;
  const activity = r >= 100 ? 20 : r >= 30 ? 15 : r >= 10 ? 10 : r > 0 ? 5 : 2;
  add("Activity (estimate)", activity, `${r} public reviews`);

  if (i.google_rating != null) {
    const q = i.google_rating >= 4.3 ? 10 : i.google_rating >= 3.8 ? 6 : 2;
    add("Reputation", q, `Rated ${i.google_rating.toFixed(1)}★`);
  }

  if (i.has_social) add("Marketing-minded", 5, "Active on social media");

  const ind = (i.industry ?? "").toLowerCase();
  if (
    ind &&
    i.targetIndustries.some((t) => ind.includes(t.toLowerCase()) || t.toLowerCase().includes(ind))
  ) {
    add("Target industry", 10, `Matches target industry (${i.industry})`);
  }

  const raw = reasons.reduce((s, x) => s + x.points, 0);
  const score = Math.max(1, Math.min(100, Math.round(raw)));
  return { score, reasons, sizeEstimate: sizeEstimate(i.google_reviews) };
}
