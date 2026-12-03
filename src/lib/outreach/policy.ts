/**
 * Hard guardrails. These live in code, not in prompts or the database, so no agent
 * (and no "strategy proposal") can rewrite them. Every outbound message passes here.
 */
import { money } from "./markets";
import type { Mode } from "./types";

// POPIA (South Africa) and GDPR/PECR-style regimes: electronic direct marketing to a
// prospect needs consent; a single approach to ASK for consent is the safe pattern.
// The UAE (PDPL, TDRA marketing rules) is treated the same way, conservatively.
// The USA (CAN-SPAM) allows follow-ups but requires an opt-out and a postal address.
const CONSENT_FIRST = new Set([
  "ZA",
  "AE",
  "GB",
  "IE",
  "DE",
  "FR",
  "NL",
  "BE",
  "IT",
  "ES",
  "PT",
  "AT",
  "SE",
  "DK",
  "FI",
  "PL",
  "CZ",
  "GR",
  "HU",
  "RO",
  "BG",
  "HR",
  "SI",
  "SK",
  "LT",
  "LV",
  "EE",
  "LU",
  "MT",
  "CY",
  "NO",
  "IS",
  "CH",
]);

export type ComplianceProfile = "consent_first" | "standard";

export function complianceProfile(country: string | null | undefined): ComplianceProfile {
  return CONSENT_FIRST.has((country ?? "ZA").toUpperCase()) ? "consent_first" : "standard";
}

/** How many unanswered follow-ups may be sent after a first touch. */
export function allowedFollowups(
  country: string | null | undefined,
  maxFollowups: number,
  hasReplied: boolean,
): number {
  if (hasReplied) return maxFollowups;
  return complianceProfile(country) === "consent_first" ? 0 : maxFollowups;
}

const DAY = 24 * 60 * 60 * 1000;

export type ChannelCheck = { ok: true; freeform: boolean } | { ok: false; reason: string };

/**
 * Which channels may carry which message. Reflects platform rules, not preferences:
 * - WhatsApp: business-initiated messages need prior opt-in and an approved template
 *   outside the 24h customer-service window.
 * - Messenger / Instagram: businesses may only reply to people who messaged first, within 24h.
 */
export function checkChannel(args: {
  channel: string;
  kind: "first_touch" | "followup" | "reply" | "manual";
  hasAddress: boolean;
  consent: string;
  source: string;
  lastInboundAt: string | null;
  now: Date;
}): ChannelCheck {
  const { channel, kind, hasAddress, consent, source, lastInboundAt, now } = args;
  if (!hasAddress) return { ok: false, reason: `No ${channel} address for this lead` };
  const windowOpen = !!lastInboundAt && now.getTime() - new Date(lastInboundAt).getTime() < DAY;
  switch (channel) {
    case "email":
      return { ok: true, freeform: true };
    case "whatsapp": {
      const optedIn =
        consent === "granted" || source === "enquiry" || source === "inbound" || windowOpen;
      if (!optedIn)
        return {
          ok: false,
          reason: "WhatsApp needs the contact's opt-in before a business can message them first",
        };
      return { ok: true, freeform: windowOpen };
    }
    case "messenger":
    case "instagram":
      if (kind === "first_touch" || kind === "followup")
        return { ok: false, reason: `${channel} does not allow businesses to start conversations` };
      if (!windowOpen)
        return {
          ok: false,
          reason: `${channel} only allows replies within 24 hours of the client's last message`,
        };
      return { ok: true, freeform: true };
    default:
      return { ok: false, reason: `Unknown channel ${channel}` };
  }
}

const BANNED: [RegExp, string][] = [
  [/\bguarantee[ds]?\b/i, "Promises a guarantee"],
  [
    /\b(#\s?1|number one|first page of google|top of google|rank(ed)? first)\b/i,
    "Promises search rankings",
  ],
  [
    /\b(100\s?%|double|triple) (more )?(sales|customers|revenue|traffic)\b/i,
    "Promises business results",
  ],
  [
    /\b(our (happy )?clients (say|said|love)|testimonial|award[- ]winning)\b/i,
    "Claims testimonials or awards that are not on record",
  ],
  [
    /\b(limited time|act now|only \d+ (spots|slots) left|expires today)\b/i,
    "Uses pressure tactics",
  ],
];

export const OPT_OUT_LINE =
  "If you'd prefer not to hear from us, just reply STOP and we won't contact you again.";

export type ContentCheck = {
  issues: string[];
  mentionedAmounts: number[];
  belowFloor: boolean;
  missingOptOut: boolean;
};

/** Amounts written in a message, e.g. "R6 500", "ZAR 9000", "$3,500", "USD 900", "AED 5,500". */
export function extractAmounts(text: string): number[] {
  const out: number[] = [];
  const rx =
    /(?:\b(?:R|ZAR|USD|AED)\s?|\bUS\$|\$)\s?(\d{1,3}(?:[ ,\u00a0]\d{3})+|\d+)(?:\.\d{2})?\b/g;
  for (const m of text.matchAll(rx)) {
    const n = Number(m[1]!.replace(/[ ,\u00a0]/g, ""));
    if (Number.isFinite(n) && n >= 100) out.push(n);
  }
  return out;
}

export function checkContent(
  body: string,
  opts: { kind: string; priceFloor: number | null; currency?: string },
): ContentCheck {
  const issues: string[] = [];
  for (const [rx, label] of BANNED) if (rx.test(body)) issues.push(label);
  const amounts = extractAmounts(body);
  const belowFloor = opts.priceFloor != null && amounts.some((a) => a < opts.priceFloor!);
  if (belowFloor)
    issues.push(
      `Mentions a price below the approved floor (${money(opts.priceFloor, opts.currency ?? "ZAR")})`,
    );
  const needsOptOut = opts.kind === "first_touch" || opts.kind === "followup";
  const missingOptOut = needsOptOut && !/\bSTOP\b/.test(body);
  if (body.trim().length < 10) issues.push("Message is empty or too short");
  if (body.length > 3000) issues.push("Message is too long");
  return { issues, mentionedAmounts: amounts, belowFloor, missingOptOut };
}

export type SendDecision = { action: "send" | "approve" | "block"; reasons: string[] };

/**
 * Final decision for one outbound message.
 * - block: must not be sent at all (opt-out, suppression, channel not allowed).
 * - approve: goes to the owner's approval queue.
 * - send: may be sent automatically.
 */
export function decideSend(a: {
  mode: Mode;
  kind: "first_touch" | "followup" | "reply" | "manual";
  agentsActive: boolean;
  optedOut: boolean;
  suppressed: boolean;
  channel: ChannelCheck;
  content: ContentCheck;
  escalation: string | null;
  /** Deal value in the base currency, compared with the threshold. */
  dealValue: number | null;
  highValueThreshold: number;
  baseCurrency?: string;
  dailyRemaining: number;
  ownerApproved: boolean;
}): SendDecision {
  const block: string[] = [];
  if (a.optedOut) block.push("Contact has opted out");
  if (a.suppressed) block.push("Address is on the do-not-contact list");
  if (!a.channel.ok) block.push(a.channel.reason);
  if (block.length) return { action: "block", reasons: block };

  // Owner-approved messages still respect opt-outs and channel rules above, but nothing else.
  if (a.ownerApproved || a.kind === "manual") {
    if (a.content.belowFloor && !a.ownerApproved)
      return { action: "approve", reasons: ["Price below approved floor"] };
    return { action: "send", reasons: [] };
  }

  const approve: string[] = [];
  if (a.mode !== "autonomous")
    approve.push(
      `${a.mode === "manual" ? "Manual" : "Supervised"} mode: every message needs your approval`,
    );
  if (!a.agentsActive) approve.push("Agents are paused");
  if (a.escalation) approve.push(a.escalation);
  if (a.content.issues.length) approve.push(...a.content.issues);
  if (a.dealValue != null && a.dealValue >= a.highValueThreshold)
    approve.push(`High-value deal (${money(a.dealValue, a.baseCurrency ?? "ZAR")})`);
  if ((a.kind === "first_touch" || a.kind === "followup") && a.dailyRemaining <= 0)
    approve.push("Daily outreach limit reached");
  return approve.length ? { action: "approve", reasons: approve } : { action: "send", reasons: [] };
}

/** True when `now` falls inside quiet hours in the given time zone (start may be > end, e.g. 18→8). */
export function inQuietHours(now: Date, timeZone: string, start: number, end: number): boolean {
  if (start === end) return false;
  let hour: number;
  try {
    hour = Number(
      new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(now),
    );
  } catch {
    hour = now.getUTCHours();
  }
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

export function withOptOut(body: string, kind: string): string {
  if ((kind === "first_touch" || kind === "followup") && !/\bSTOP\b/.test(body))
    return `${body.trimEnd()}\n\n${OPT_OUT_LINE}`;
  return body;
}

/**
 * Legal footer for commercial email. CAN-SPAM requires a valid postal address in every
 * marketing email to US recipients, so US outreach is blocked until the owner adds one.
 */
export function legalFooter(a: {
  country: string | null | undefined;
  channel: string;
  kind: string;
  businessAddress: string | null | undefined;
}): { ok: true; footer: string | null } | { ok: false; reason: string } {
  const commercial = a.kind === "first_touch" || a.kind === "followup";
  if (!commercial || a.channel !== "email") return { ok: true, footer: null };
  const address = a.businessAddress?.trim();
  if ((a.country ?? "").toUpperCase() === "US" && !address)
    return {
      ok: false,
      reason:
        "US marketing email must include your postal address (CAN-SPAM). Add your business address in the Command Centre.",
    };
  return {
    ok: true,
    footer: address ? `WisdomCorp · ${address.replace(/\s*\n\s*/g, ", ")}` : null,
  };
}

export function withFooter(body: string, footer: string | null): string {
  if (!footer || body.includes(footer)) return body;
  return `${body.trimEnd()}\n\n${footer}`;
}
