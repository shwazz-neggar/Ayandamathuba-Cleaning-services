/**
 * The only facts agents may state about WisdomCorp. Built from the same content the public
 * website uses, so the agents can't invent services, projects, testimonials or guarantees.
 */
import { PORTFOLIO, PROCESS, SERVICES } from "@/lib/content";
import type { PricingRule } from "./types";

export function approvedFacts(opts: {
  rules: Pick<PricingRule, "service_slug" | "label" | "base_price" | "active">[];
  websiteUrl: string | null;
}): string {
  const site = opts.websiteUrl?.replace(/\/$/, "") ?? null;
  const services = SERVICES.map((s) => {
    const rule = opts.rules.find((r) => r.service_slug === s.slug && r.active);
    const price = rule
      ? ` Typical starting price: R${Number(rule.base_price).toLocaleString("en-ZA")}.`
      : "";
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
    "WisdomCorp is a South African web development agency. Prices are in South African rand (ZAR).",
  ].join("\n");
}
