import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import type { AgentName } from "@/lib/outreach/types";

export type Db = SupabaseClient<Database>;
export type Env = Record<string, string | undefined>;

/** Everything an agent needs. Injected so tests can swap the database, network and clock. */
export type Ctx = {
  db: Db;
  env: Env;
  fetch: typeof fetch;
  now: () => Date;
  /** Looks up a signed-up user's email and whether they confirmed it (Supabase Auth admin API). */
  authUser: (id: string) => Promise<{ email: string | null; confirmed: boolean } | null>;
};

export function readEnv(): Env {
  return typeof process !== "undefined" ? (process.env as Env) : {};
}

/** Accepts the AI_API_KEY name too when it holds an Anthropic key. */
export function withKeyAliases(env: Env): Env {
  const out = { ...env };
  if (!out["ANTHROPIC_API_KEY"] && out["AI_API_KEY"]?.startsWith("sk-ant-"))
    out["ANTHROPIC_API_KEY"] = out["AI_API_KEY"];
  return out;
}

export async function createCtx(): Promise<Ctx> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const ctx: Ctx = {
    db: supabaseAdmin as unknown as Db,
    env: withKeyAliases(readEnv()),
    fetch: (...a) => fetch(...a),
    now: () => new Date(),
    authUser: async (id) => {
      const r = await supabaseAdmin.auth.admin.getUserById(id);
      if (r.error || !r.data.user) return null;
      return { email: r.data.user.email ?? null, confirmed: !!r.data.user.email_confirmed_at };
    },
  };
  await loadConnectedAccounts(ctx);
  return ctx;
}

/**
 * Mailboxes connected with the in-app "Connect Gmail" button are stored server-side
 * (channel_credentials, service role only). Secrets set by hand take priority.
 */
export async function loadConnectedAccounts(ctx: Ctx): Promise<void> {
  if (ctx.env["GMAIL_REFRESH_TOKEN"]) return;
  const r = await ctx.db
    .from("channel_credentials")
    .select("account,secret")
    .eq("provider", "gmail")
    .maybeSingle();
  const secret = (r.data?.secret ?? {}) as Record<string, unknown>;
  if (r.data && typeof secret["refresh_token"] === "string") {
    ctx.env["GMAIL_REFRESH_TOKEN"] = secret["refresh_token"];
    ctx.env["GMAIL_SENDER"] = r.data.account;
  }
}

/** Throws a readable error for a failed Supabase call; returns data otherwise. */
export function must<T>(
  res: { data: T; error: { message: string } | null },
  what: string,
): NonNullable<T> {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  // Supabase returns data for every successful select; writes without .select() return null and callers ignore it.
  return res.data as NonNullable<T>;
}

export async function logActivity(
  ctx: Ctx,
  agent: AgentName | "SYSTEM",
  action: string,
  summary: string,
  opts: { level?: "info" | "warn" | "error"; leadId?: string | null; meta?: Json } = {},
): Promise<void> {
  const { error } = await ctx.db.from("agent_activity").insert({
    agent,
    action,
    summary: summary.slice(0, 500),
    level: opts.level ?? "info",
    lead_id: opts.leadId ?? null,
    meta: opts.meta ?? {},
  });
  if (error) console.error(`[activity] ${error.message}`);
}

export type NotifyInput = {
  kind: string;
  title: string;
  body?: string;
  priority?: "low" | "normal" | "high";
  leadId?: string | null;
  dedupeKey?: string;
};

export async function notify(ctx: Ctx, n: NotifyInput): Promise<void> {
  const row = {
    kind: n.kind,
    title: n.title.slice(0, 200),
    body: n.body?.slice(0, 2000) ?? null,
    priority: n.priority ?? "normal",
    lead_id: n.leadId ?? null,
    dedupe_key: n.dedupeKey ?? null,
  };
  const res = n.dedupeKey
    ? await ctx.db
        .from("notifications")
        .upsert(row, { onConflict: "dedupe_key", ignoreDuplicates: true })
    : await ctx.db.from("notifications").insert(row);
  if (res.error) console.error(`[notify] ${res.error.message}`);
}

export async function recordUsage(
  ctx: Ctx,
  u: {
    provider: string;
    operation: string;
    agent?: string;
    inputTokens?: number;
    outputTokens?: number;
    costUsd?: number;
    ok?: boolean;
    error?: string;
  },
): Promise<void> {
  await ctx.db.from("api_usage").insert({
    provider: u.provider,
    operation: u.operation,
    agent: u.agent ?? null,
    input_tokens: u.inputTokens ?? 0,
    output_tokens: u.outputTokens ?? 0,
    cost_usd: u.costUsd ?? 0,
    ok: u.ok ?? true,
    error: u.error?.slice(0, 500) ?? null,
  });
}

export async function setIntegrationStatus(
  ctx: Ctx,
  provider: string,
  status: "not_configured" | "connected" | "error",
  detail: string | null,
): Promise<void> {
  await ctx.db.from("integration_status").upsert(
    {
      provider,
      status,
      detail: detail?.slice(0, 500) ?? null,
      checked_at: ctx.now().toISOString(),
    },
    { onConflict: "provider" },
  );
}
