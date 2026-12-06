/**
 * Server functions for the Z.O.E command centre. Bundled for the browser, so server modules
 * are imported inside handlers, and each handler re-checks the caller's team position.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type Area = "read" | "crm" | "finance" | "approve" | "settings";

async function zoeCtx(userId: string, area: Area) {
  const { createCtx } = await import("@/server/outreach/ctx.server");
  const { requireArea } = await import("@/server/outreach/team.server");
  const zoe = await import("@/server/outreach/zoe.server");
  const ctx = await createCtx();
  const position = await requireArea(ctx, userId, area);
  const me = await zoe.personFor(ctx, userId, position);
  return { ctx, me, zoe };
}
const fail = (e: unknown) => ({
  ok: false as const,
  message: e instanceof Error ? e.message : String(e),
});

export const getZoeOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { ctx, me, zoe } = await zoeCtx(context.userId, "read");
    return { ...(await zoe.overview(ctx)), me: { name: me.name, position: me.position } };
  });

/** Records the instruction, then runs it. The operation is visible (queued → active) at once. */
export const zoeCommand = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ text: z.string().min(1).max(4000) }))
  .handler(async ({ data, context }) => {
    const { ctx, me, zoe } = await zoeCtx(context.userId, "read");
    let id: string | null = null;
    try {
      id = (await zoe.createOperation(ctx, me, data.text)).id;
      const r = await zoe.executeOperation(ctx, me, id);
      return { ok: r.status !== "failed", operationId: id, status: r.status, message: r.reply };
    } catch (e) {
      return { ...fail(e), operationId: id, status: "failed" };
    }
  });

export const zoeDecide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ operationId: z.string().uuid(), decision: z.enum(["approve", "reject"]) }))
  .handler(async ({ data, context }) => {
    const { ctx, me, zoe } = await zoeCtx(context.userId, "read");
    try {
      const message =
        data.decision === "approve"
          ? await zoe.approveOperation(ctx, me, data.operationId)
          : await zoe.rejectOperation(ctx, me, data.operationId);
      return { ok: true as const, message };
    } catch (e) {
      return fail(e);
    }
  });

export const zoeFeedback = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      operationId: z.string().uuid(),
      helpful: z.boolean(),
      note: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { ctx, me, zoe } = await zoeCtx(context.userId, "read");
    try {
      return {
        ok: true as const,
        message: await zoe.giveFeedback(ctx, me, {
          operationId: data.operationId,
          helpful: data.helpful,
          ...(data.note ? { note: data.note } : {}),
        }),
      };
    } catch (e) {
      return fail(e);
    }
  });

const Category = z.enum([
  "lead_source",
  "outreach",
  "communication",
  "conversion",
  "team",
  "business",
  "preference",
]);

export const zoeAddMemory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ category: Category, content: z.string().min(3).max(600) }))
  .handler(async ({ data, context }) => {
    const { ctx, me, zoe } = await zoeCtx(context.userId, "read");
    return { ok: true as const, message: await zoe.addMemory(ctx, me, data) };
  });

export const zoeDecideMemory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid(), decision: z.enum(["approve", "reject"]) }))
  .handler(async ({ data, context }) => {
    const { ctx, me, zoe } = await zoeCtx(context.userId, "approve");
    return { ok: true as const, message: await zoe.decideMemory(ctx, me, data) };
  });
