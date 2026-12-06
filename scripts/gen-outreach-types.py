"""Generates Supabase-style table typings for the outreach migration.
Lovable regenerates src/integrations/supabase/types.ts after applying migrations;
this keeps the local copy in sync until then. Spec: (column, ts_type, nullable, has_default)."""
import re, sys
S, N, B, J, A = "string", "number", "boolean", "Json", "string[]"
T = {
 "outreach_settings": [("id",N,0,1),("operating_mode",S,0,1),("agents_active",B,0,1),("target_countries",A,0,1),("target_cities",A,0,1),("industries",A,0,1),("services_to_promote",A,0,1),("daily_lead_target",N,0,1),("daily_outreach_limit",N,0,1),("preferred_channels",A,0,1),("min_lead_score",N,0,1),("followup_interval_days",N,0,1),("max_followups",N,0,1),("max_discount_pct",N,0,1),("high_value_threshold",N,0,1),("min_margin_pct",N,0,1),("hourly_cost",N,0,1),("currency",S,0,1),("ai_model",S,0,1),("sender_name",S,0,1),("owner_email",S,1,1),("business_address",S,1,1),("payment_instructions",S,1,1),("website_url",S,1,1),("quiet_hours_start",N,0,1),("quiet_hours_end",N,0,1),("timezone",S,0,1),("fx_rates",J,0,1),("updated_at",S,0,1)],
 "pricing_rules": [("service_slug",S,0,0),("label",S,0,0),("base_price",N,0,0),("min_price",N,0,0),("est_hours",N,0,0),("description",S,1,1),("active",B,0,1),("updated_at",S,0,1)],
 "leads": [("id",S,0,1),("business_name",S,0,0),("industry",S,1,1),("country",S,1,1),("city",S,1,1),("address",S,1,1),("phone",S,1,1),("email",S,1,1),("whatsapp",S,1,1),("contact_name",S,1,1),("website_url",S,1,1),("website_status",S,0,1),("instagram_url",S,1,1),("facebook_url",S,1,1),("google_rating",N,1,1),("google_reviews",N,1,1),("source",S,0,1),("source_ref",S,1,1),("dedupe_key",S,0,0),("lead_score",N,1,1),("score_reasons",J,0,1),("size_estimate",S,1,1),("research_notes",S,1,1),("researched_at",S,1,1),("recommended_service",S,1,1),("recommended_price",N,1,1),("min_price",N,1,1),("estimated_cost",N,1,1),("expected_profit",N,1,1),("price_confidence",N,1,1),("price_reason",S,1,1),("assigned_agent",S,0,1),("stage",S,0,1),("lost_reason",S,1,1),("estimated_value",N,1,1),("actual_value",N,1,1),("next_followup_at",S,1,1),("followup_count",N,0,1),("last_contacted_at",S,1,1),("last_inbound_at",S,1,1),("contact_consent",S,0,1),("opted_out",B,0,1),("opted_out_at",S,1,1),("needs_human",B,0,1),("enquiry_id",S,1,1),("notes",S,1,1),("currency",S,0,1),("created_at",S,0,1),("updated_at",S,0,1)],
 "suppression_list": [("address",S,0,0),("reason",S,0,0),("lead_id",S,1,1),("created_at",S,0,1)],
 "conversations": [("id",S,0,1),("lead_id",S,0,0),("channel",S,0,0),("contact_address",S,0,0),("external_thread_id",S,1,1),("status",S,0,1),("assigned_agent",S,0,1),("last_inbound_at",S,1,1),("last_message_at",S,1,1),("created_at",S,0,1)],
 "messages": [("id",S,0,1),("conversation_id",S,0,0),("lead_id",S,0,0),("direction",S,0,0),("channel",S,0,0),("subject",S,1,1),("body",S,0,0),("status",S,0,0),("agent",S,1,1),("kind",S,0,1),("intent",S,1,1),("sentiment",S,1,1),("external_id",S,1,1),("idempotency_key",S,1,1),("error",S,1,1),("approval_reason",S,1,1),("meta",J,0,1),("created_at",S,0,1),("sent_at",S,1,1)],
 "approvals": [("id",S,0,1),("kind",S,0,0),("lead_id",S,1,1),("message_id",S,1,1),("title",S,0,0),("reason",S,0,0),("payload",J,0,1),("status",S,0,1),("decided_by",S,1,1),("decided_at",S,1,1),("created_at",S,0,1)],
 "quotes": [("id",S,0,1),("number",S,0,1),("lead_id",S,0,0),("items",J,0,0),("subtotal",N,0,0),("discount",N,0,1),("total",N,0,0),("currency",S,0,1),("status",S,0,1),("valid_until",S,1,1),("notes",S,1,1),("created_by",S,0,1),("created_at",S,0,1)],
 "invoices": [("id",S,0,1),("number",S,0,1),("lead_id",S,0,0),("quote_id",S,1,1),("items",J,0,0),("total",N,0,0),("amount_paid",N,0,1),("currency",S,0,1),("status",S,0,1),("due_date",S,1,1),("issued_at",S,1,1),("created_at",S,0,1)],
 "payments": [("id",S,0,1),("invoice_id",S,0,0),("amount",N,0,0),("method",S,0,0),("reference",S,1,1),("verified_by",S,0,0),("paid_at",S,0,1),("created_at",S,0,1)],
 "agent_activity": [("id",N,0,1),("agent",S,0,0),("action",S,0,0),("summary",S,0,0),("level",S,0,1),("lead_id",S,1,1),("meta",J,0,1),("created_at",S,0,1)],
 "notifications": [("id",S,0,1),("kind",S,0,0),("priority",S,0,1),("title",S,0,0),("body",S,1,1),("lead_id",S,1,1),("dedupe_key",S,1,1),("read_at",S,1,1),("emailed_at",S,1,1),("created_at",S,0,1)],
 "jobs": [("id",S,0,1),("type",S,0,0),("payload",J,0,1),("status",S,0,1),("attempts",N,0,1),("max_attempts",N,0,1),("run_at",S,0,1),("locked_at",S,1,1),("dedupe_key",S,1,1),("last_error",S,1,1),("result",J,1,1),("created_at",S,0,1),("finished_at",S,1,1)],
 "api_usage": [("id",N,0,1),("provider",S,0,0),("operation",S,0,0),("agent",S,1,1),("input_tokens",N,0,1),("output_tokens",N,0,1),("cost_usd",N,0,1),("ok",B,0,1),("error",S,1,1),("created_at",S,0,1)],
 "integration_status": [("provider",S,0,0),("status",S,0,0),("detail",S,1,1),("checked_at",S,0,1)],
 "agent_strategies": [("id",S,0,1),("agent",S,0,0),("title",S,0,0),("guidance",S,0,0),("rationale",S,1,1),("status",S,0,1),("proposed_by",S,0,1),("decided_by",S,1,1),("decided_at",S,1,1),("created_at",S,0,1)],
 "market_prices": [("country",S,0,0),("service_slug",S,0,0),("currency",S,0,0),("base_price",N,0,0),("min_price",N,0,0),("updated_at",S,0,1)],
 "team_members": [("user_id",S,0,0),("email",S,0,0),("display_name",S,1,1),("position",S,0,0),("active",B,0,1),("created_at",S,0,1)],
 "team_invites": [("email",S,0,0),("position",S,0,0),("display_name",S,1,1),("invited_by",S,1,1),("accepted_by",S,1,1),("accepted_at",S,1,1),("created_at",S,0,1)],
 "assistants": [("user_id",S,0,0),("name",S,0,0),("personality",S,0,1),("created_at",S,0,1),("updated_at",S,0,1)],
 "assistant_messages": [("id",N,0,1),("user_id",S,0,0),("role",S,0,0),("content",S,0,0),("meta",J,0,1),("created_at",S,0,1)],
 "tasks": [("id",S,0,1),("title",S,0,0),("details",S,1,1),("status",S,0,1),("priority",S,0,1),("assignee",S,1,1),("created_by",S,1,1),("source",S,0,1),("lead_id",S,1,1),("dedupe_key",S,1,1),("due_at",S,1,1),("completed_at",S,1,1),("created_at",S,0,1)],
 "goals": [("id",S,0,1),("title",S,0,0),("target_profit",N,0,0),("currency",S,0,0),("starts_at",S,0,1),("deadline",S,0,0),("status",S,0,1),("created_by",S,1,1),("created_at",S,0,1)],
 "channel_credentials": [("provider",S,0,0),("account",S,0,0),("secret",J,0,0),("connected_by",S,1,1),("updated_at",S,0,1)],
 "oauth_states": [("state",S,0,0),("user_id",S,0,0),("redirect_uri",S,0,0),("created_at",S,0,1)],
 "zoe_operations": [("id",S,0,1),("title",S,0,0),("command",S,0,0),("module",S,0,1),("priority",S,0,1),("status",S,0,1),("assigned_to",S,0,1),("assignee",S,1,1),("created_by",S,0,0),("result",S,1,1),("error",S,1,1),("tools_used",A,0,1),("pending_actions",J,0,1),("needs_approval",B,0,1),("decided_by",S,1,1),("decided_at",S,1,1),("feedback",S,1,1),("created_at",S,0,1),("started_at",S,1,1),("completed_at",S,1,1)],
 "zoe_events": [("id",N,0,1),("operation_id",S,0,0),("kind",S,0,0),("text",S,0,0),("created_at",S,0,1)],
 "zoe_memory": [("id",S,0,1),("category",S,0,0),("content",S,0,0),("status",S,0,1),("proposed_by",S,0,1),("created_by",S,1,1),("operation_id",S,1,1),("decided_by",S,1,1),("decided_at",S,1,1),("created_at",S,0,1)],
}
# Foreign keys, so embedded selects (e.g. "*, lead:leads(...)") are typed.
FK = {
 "approvals": [("lead_id","leads"),("message_id","messages")],
 "conversations": [("lead_id","leads")],
 "messages": [("conversation_id","conversations"),("lead_id","leads")],
 "quotes": [("lead_id","leads")],
 "invoices": [("lead_id","leads"),("quote_id","quotes")],
 "payments": [("invoice_id","invoices")],
 "notifications": [("lead_id","leads")],
 "agent_activity": [("lead_id","leads")],
 "suppression_list": [("lead_id","leads")],
 "tasks": [("lead_id","leads")],
 "zoe_events": [("operation_id","zoe_operations")],
 "zoe_memory": [("operation_id","zoe_operations")],
}
def rels(name):
    fk = FK.get(name, [])
    if not fk: return "[]"
    items = "\n".join(f'          {{\n            foreignKeyName: "{name}_{c}_fkey"\n            columns: ["{c}"]\n            isOneToOne: false\n            referencedRelation: "{r}"\n            referencedColumns: ["id"]\n          }},' for c, r in fk)
    return "[\n" + items + "\n        ]"
def t(ty, nul): return ty + (" | null" if nul else "")
out = []
for name in sorted(T):
    cols = sorted(T[name])
    row = "\n".join(f"          {c}: {t(ty,n)}" for c,ty,n,d in cols)
    ins = "\n".join(f"          {c}{'?' if (d or n) else ''}: {t(ty,n)}" for c,ty,n,d in cols)
    upd = "\n".join(f"          {c}?: {t(ty,n)}" for c,ty,n,d in cols)
    out.append(f"      {name}: {{\n        Row: {{\n{row}\n        }}\n        Insert: {{\n{ins}\n        }}\n        Update: {{\n{upd}\n        }}\n        Relationships: {rels(name)}\n      }}")
tables = "      // outreach:start (generated by scripts/gen-outreach-types.py)\n" + "\n".join(out) + "\n      // outreach:end"
fns = """      admin_exists: { Args: never; Returns: boolean }
      claim_first_admin: { Args: { _user_id: string }; Returns: boolean }
      claim_jobs: {
        Args: { _limit: number }
        Returns: Database["public"]["Tables"]["jobs"]["Row"][]
      }
"""
p = "src/integrations/supabase/types.ts"
s = open(p).read()
if "// outreach:start" in s:
    s = re.sub(r"      // outreach:start.*?// outreach:end", lambda _m: tables, s, count=1, flags=re.S)
else:
    s = re.sub(r"(    Tables: \{\n)(?:      (?:%s): \{.*?\n        Relationships: \[\]\n      \}\n)*" % "|".join(T), r"\1", s, flags=re.S)
    s = s.replace("    Tables: {\n", "    Tables: {\n" + tables + "\n", 1)
if "claim_jobs" not in s:
    s = s.replace("    Functions: {\n", "    Functions: {\n" + fns, 1)
team_fns = """      team_can: { Args: { _user_id: string; _area: string }; Returns: boolean }
      team_position: { Args: { _user_id: string }; Returns: string | null }
"""
if "team_can" not in s:
    s = s.replace("    Functions: {\n", "    Functions: {\n" + team_fns, 1)
open(p, "w").write(s)
print("ok")
