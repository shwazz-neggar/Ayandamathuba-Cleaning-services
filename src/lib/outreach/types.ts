import type { Database } from "@/integrations/supabase/types";

type Tables = Database["public"]["Tables"];
export type Lead = Tables["leads"]["Row"];
export type LeadInsert = Tables["leads"]["Insert"];
export type Settings = Tables["outreach_settings"]["Row"];
export type PricingRule = Tables["pricing_rules"]["Row"];
export type Conversation = Tables["conversations"]["Row"];
export type Message = Tables["messages"]["Row"];
export type Approval = Tables["approvals"]["Row"];
export type Job = Tables["jobs"]["Row"];
export type Quote = Tables["quotes"]["Row"];
export type Invoice = Tables["invoices"]["Row"];
export type Strategy = Tables["agent_strategies"]["Row"];

export const AGENTS = ["DOOM", "ZOE", "AXL", "JJ", "JONES"] as const;
export type AgentName = (typeof AGENTS)[number];

export const AGENT_PROFILES: Record<AgentName, { title: string; role: string }> = {
  DOOM: {
    title: "Chief Strategy & Operations",
    role: "Plans the day, assigns work, watches performance and escalates to you.",
  },
  ZOE: {
    title: "Lead Research & Intelligence",
    role: "Finds businesses, verifies contact details, researches and scores them 1–100.",
  },
  AXL: {
    title: "Sales & Outreach",
    role: "Writes personalised first messages and follow-ups and spots buying signals.",
  },
  JJ: {
    title: "Client Relations & Negotiation",
    role: "Reads replies, answers questions, handles objections within your limits.",
  },
  JONES: {
    title: "Finance & Administration",
    role: "Prices work, prepares quotes and invoices, records verified payments.",
  },
};

export const STAGES = [
  "new",
  "researched",
  "qualified",
  "contacted",
  "replied",
  "interested",
  "negotiating",
  "won",
  "lost",
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  new: "New lead",
  researched: "Researched",
  qualified: "Qualified",
  contacted: "Contacted",
  replied: "Replied",
  interested: "Interested",
  negotiating: "Negotiating",
  won: "Won",
  lost: "Lost",
};

export const CHANNELS = ["email", "whatsapp", "messenger", "instagram"] as const;
export type Channel = (typeof CHANNELS)[number];

export const MODES = ["manual", "supervised", "autonomous"] as const;
export type Mode = (typeof MODES)[number];

export const MODE_INFO: Record<Mode, { label: string; text: string }> = {
  manual: {
    label: "Manual",
    text: "Agents only work when you press a button. Every message is drafted for your approval.",
  },
  supervised: {
    label: "Supervised autonomy",
    text: "Agents research and draft on schedule. You approve every message before it is sent.",
  },
  autonomous: {
    label: "Autonomous",
    text: "Agents send routine outreach and answer routine questions within your rules. Escalations still come to you.",
  },
};

/** Ordering used to stop the pipeline from moving a lead backwards automatically. */
export function stageRank(stage: string): number {
  const i = (STAGES as readonly string[]).indexOf(stage);
  return i < 0 ? 0 : i;
}
