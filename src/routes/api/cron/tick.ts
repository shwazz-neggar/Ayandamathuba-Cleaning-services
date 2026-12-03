import { createFileRoute } from "@tanstack/react-router";

/** Scheduler entry point. A cron service calls this every few minutes with CRON_SECRET. */
async function tick(request: Request): Promise<Response> {
  const { createCtx, logActivity, readEnv } = await import("@/server/outreach/ctx.server");
  const { checkCronRequest } = await import("@/server/outreach/cron-auth.server");
  const denied = await checkCronRequest(readEnv(), request);
  if (denied) return denied;
  const { runTick } = await import("@/server/outreach/tick.server");
  const ctx = await createCtx();
  try {
    const result = await runTick(ctx);
    await ctx.db.from("integration_status").upsert(
      {
        provider: "cron",
        status: "connected",
        detail: `Last tick ran ${result.ran} jobs`,
        checked_at: new Date().toISOString(),
      },
      { onConflict: "provider" },
    );
    return Response.json({ ok: true, ...result });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await logActivity(ctx, "SYSTEM", "tick_failed", `Scheduler error: ${message}`, {
      level: "error",
    });
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/cron/tick")({
  server: {
    handlers: { POST: ({ request }) => tick(request), GET: ({ request }) => tick(request) },
  },
});
