/** Postgres-backed job queue with retries, backoff and duplicate prevention. */
import type { Json } from "@/integrations/supabase/types";
import type { Ctx } from "./ctx.server";

/** Throw from a job to run it again later without counting it as a failure. */
export class Reschedule extends Error {
  constructor(
    readonly delayMinutes: number,
    message: string,
  ) {
    super(message);
  }
}

export async function enqueue(
  ctx: Ctx,
  type: string,
  payload: Record<string, Json>,
  opts: { dedupeKey?: string; runAt?: Date; maxAttempts?: number } = {},
): Promise<boolean> {
  const row = {
    type,
    payload,
    dedupe_key: opts.dedupeKey ?? null,
    run_at: (opts.runAt ?? ctx.now()).toISOString(),
    max_attempts: opts.maxAttempts ?? 4,
  };
  const res = await ctx.db.from("jobs").insert(row);
  if (res.error) {
    if (/duplicate|unique/i.test(res.error.message)) return false; // already queued
    throw new Error(`enqueue ${type}: ${res.error.message}`);
  }
  return true;
}

export type JobHandler = (ctx: Ctx, payload: Record<string, unknown>) => Promise<unknown>;

export async function runJobs(
  ctx: Ctx,
  handlers: Record<string, JobHandler>,
  opts: {
    maxJobs: number;
    budgetMs: number;
    onError?: (type: string, err: string, dead: boolean) => Promise<void>;
  },
): Promise<{ ran: number; failed: number }> {
  const started = Date.now();
  let ran = 0;
  let failed = 0;
  while (ran < opts.maxJobs && Date.now() - started < opts.budgetMs) {
    const claim = await ctx.db.rpc("claim_jobs", { _limit: Math.min(5, opts.maxJobs - ran) });
    if (claim.error) throw new Error(`claim jobs: ${claim.error.message}`);
    const jobs = claim.data ?? [];
    if (!jobs.length) break;
    for (const job of jobs) {
      ran++;
      const handler = handlers[job.type];
      try {
        if (!handler) throw new Error(`No handler for job type ${job.type}`);
        const result = await handler(ctx, (job.payload ?? {}) as Record<string, unknown>);
        await ctx.db
          .from("jobs")
          .update({
            status: "done",
            finished_at: ctx.now().toISOString(),
            result: (result ?? null) as Json,
            last_error: null,
          })
          .eq("id", job.id);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (e instanceof Reschedule) {
          await ctx.db
            .from("jobs")
            .update({
              status: "queued",
              attempts: Math.max(0, job.attempts - 1),
              run_at: new Date(ctx.now().getTime() + e.delayMinutes * 60_000).toISOString(),
              last_error: msg,
            })
            .eq("id", job.id);
          continue;
        }
        failed++;
        const dead = job.attempts >= job.max_attempts;
        const backoffMin = 2 ** job.attempts; // 2, 4, 8, 16 minutes
        await ctx.db
          .from("jobs")
          .update(
            dead
              ? {
                  status: "dead",
                  finished_at: ctx.now().toISOString(),
                  last_error: msg.slice(0, 1000),
                }
              : {
                  status: "queued",
                  run_at: new Date(ctx.now().getTime() + backoffMin * 60_000).toISOString(),
                  last_error: msg.slice(0, 1000),
                },
          )
          .eq("id", job.id);
        await opts.onError?.(job.type, msg, dead);
      }
    }
  }
  return { ran, failed };
}
