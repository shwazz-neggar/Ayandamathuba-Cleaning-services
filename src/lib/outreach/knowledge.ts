/**
 * The only facts agents may state about WisdomCorp. Built from the same content the public
 * website uses, so the agents can't invent services, projects, testimonials or guarantees.
 */
import { PORTFOLIO, PROCESS, SERVICES } from "@/lib/content";
import { money } from "./markets";
import type { PricingRule } from "./types";

export function approvedFacts(opts: {
  rules: Pick<PricingRule, "service_slug" | "label" | "base_price" | "active">[];
  websiteUrl: string | null;
  /** Currency of `rules` (the client's market). */
  currency?: string;
  /** The client's market, e.g. "United Arab Emirates". */
  country?: string | null;
}): string {
  const currency = opts.currency ?? "ZAR";
  const site = opts.websiteUrl?.replace(/\/$/, "") ?? null;
  const services = SERVICES.map((s) => {
    const rule = opts.rules.find((r) => r.service_slug === s.slug && r.active);
    const price = rule ? ` Typical starting price: ${money(rule.base_price, currency)}.` : "";
    return `- ${s.title} (${s.slug}): ${s.short} Includes: ${s.includes.join(", ")}.${price}`;
  }).join("\n");
  const portfolio = PORTFOLIO.map((p) => {
    const link = p.externalUrl
      ? ` Live link: ${p.externalUrl}`
      : site
        ? ` Shown at ${site}/portfolio`
        : "";
    return `- ${p.name} — ${p.status}. ${p.industry}. ${p.description}${link}`;
  }).join("\n");
  const process = PROCESS.map((s, i) => `${i + 1}. ${s.title}`).join("; ");
  return [
    "SERVICES (the only services WisdomCorp offers):",
    services,
    "",
    "PORTFOLIO (describe each with its exact status label; only 'Live Website' entries are real client work):",
    portfolio,
    "",
    `PROCESS: ${process}. Scope, price, payment schedule and timeline are confirmed in a written agreement signed before work starts.`,
    `WisdomCorp is a web development agency based in South Africa, building websites for businesses in South Africa, the United Arab Emirates and the United States. Work is done remotely.${opts.country ? ` This client is in ${opts.country}.` : ""} Prices for this client are in ${currency}.`,
  ].join("\n");
}
