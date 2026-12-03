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
};

export function readEnv(): Env {
  return typeof process !== "undefined" ? (process.env as Env) : {};
}

export async function createCtx(): Promise<Ctx> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return {
    db: supabaseAdmin as unknown as Db,
    env: readEnv(),
    fetch: (...a) => fetch(...a),
    now: () => new Date(),
  };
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
