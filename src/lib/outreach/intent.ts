/**
 * Rule-based reading of inbound messages. Used (a) as the safety net that always runs,
 * even when an AI model is configured — opt-outs and escalations can never be "talked
 * out of" by the model — and (b) as the fallback when no AI key is set.
 */

export const INTENTS = [
  "opt_out",
  "not_interested",
  "question_price",
  "question_services",
  "request_examples",
  "objection_price",
  "objection_other",
  "interested",
  "request_quote",
  "ready_to_buy",
  "negotiating",
  "legal",
  "complaint",
  "dispute_refund",
  "contract",
  "unclear",
] as const;
export type Intent = (typeof INTENTS)[number];

/** Intents that always go to the owner, in every mode. */
export const ESCALATION_INTENTS: ReadonlySet<Intent> = new Set([
  "legal",
  "complaint",
  "dispute_refund",
  "contract",
]);

const RX = {
  optOut:
    /\b(stop|unsubscribe|opt[\s-]?out|remove (me|my (number|details|email))|do ?n[o']?t (contact|message|email) (me|us)|stop (messaging|emailing|contacting))\b/i,
  notInterested:
    /\b(not interested|no thanks|no thank you|we('| a)re (fine|good|sorted)|already have (a|one|someone)|don'?t need)\b/i,
  legal:
    /\b(lawyer|attorney|legal action|sue|court|information regulator|popia complaint|cease and desist|harass(ment|ing)?)\b/i,
  dispute: /\b(refund|chargeback|dispute|scam|fraud|money back|charged (me|us) twice)\b/i,
  complaint: /\b(complain(t)?|unacceptable|terrible|disgusting|angry|furious|rude|spam(ming)?)\b/i,
  contract:
    /\b(contract|agreement|sla|terms and conditions|sign (the|an?) (document|agreement))\b/i,
  ready:
    /\b(let'?s (proceed|go ahead|do (it|this)|start)|go ahead|ready to (start|proceed|go)|how (do|can) (i|we) pay|send (me |us )?(the |an? )?invoice|(we|i)('?ll| will) take it|sounds good,? (let'?s|go)|deal\b|i'?m in\b|book (it|us) in)/i,
  quote:
    /\b(send (me |us )?(a |the )?(quote|quotation|proposal)|can (i|we) get a (quote|quotation)|formal quote)\b/i,
  priceObjection:
    /\b(too (expensive|much|pricey|high)|can'?t afford|cheaper|discount|lower (the )?price|out of (my|our) budget|best price)\b/i,
  price: /\b(how much|price|pricing|cost|charge|rates?|fees?)\b/i,
  examples:
    /\b(examples?|portfolio|previous work|samples?|show me|work you'?ve done|websites you'?ve (built|made))\b/i,
  services:
    /\b(what do you (do|offer)|services|hosting|domain|seo|maintenance|how long|timeline|turnaround)\b/i,
  interested:
    /\b(interested|tell me more|sounds (good|great|interesting)|yes please|more info(rmation)?|call me|let'?s (talk|chat|meet))\b/i,
};

export type RuleReading = {
  intent: Intent;
  optOut: boolean;
  decline: boolean;
  escalate: string | null;
};

export function readMessageRules(text: string): RuleReading {
  const t = text.trim();
  const base = { optOut: false, decline: false, escalate: null as string | null };
  // Precedence: safety first (opt-out, legal, disputes), then commercial signals.
  if (RX.optOut.test(t) || /^\s*stop\s*\.?\s*$/i.test(t))
    return { ...base, intent: "opt_out", optOut: true, decline: true };
  if (RX.legal.test(t))
    return {
      ...base,
      intent: "legal",
      escalate: "Legal or regulatory language — needs your attention",
    };
  if (RX.dispute.test(t))
    return {
      ...base,
      intent: "dispute_refund",
      escalate: "Refund, payment dispute or fraud concern",
    };
  if (RX.complaint.test(t))
    return { ...base, intent: "complaint", escalate: "Complaint or upset client" };
  if (RX.notInterested.test(t)) return { ...base, intent: "not_interested", decline: true };
  if (RX.contract.test(t))
    return {
      ...base,
      intent: "contract",
      escalate: "Contract or agreement request — requires your approval",
    };
  if (RX.ready.test(t)) return { ...base, intent: "ready_to_buy" };
  if (RX.quote.test(t)) return { ...base, intent: "request_quote" };
  if (RX.priceObjection.test(t)) return { ...base, intent: "objection_price" };
  if (RX.price.test(t)) return { ...base, intent: "question_price" };
  if (RX.examples.test(t)) return { ...base, intent: "request_examples" };
  if (RX.services.test(t)) return { ...base, intent: "question_services" };
  if (RX.interested.test(t)) return { ...base, intent: "interested" };
  return { ...base, intent: "unclear" };
}

/** Pipeline stage implied by an intent (the engine never moves a lead backwards). */
export function stageForIntent(intent: Intent): string | null {
  switch (intent) {
    case "opt_out":
    case "not_interested":
      return "lost";
    case "objection_price":
    case "negotiating":
      return "negotiating";
    case "interested":
    case "request_quote":
    case "request_examples":
    case "question_price":
    case "question_services":
      return "interested";
    case "ready_to_buy":
      return "negotiating";
    default:
      return "replied";
  }
}
