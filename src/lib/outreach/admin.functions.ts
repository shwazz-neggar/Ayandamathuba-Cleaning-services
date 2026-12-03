/**
 * Server functions for the owner's Command Centre. This file is bundled for the browser too,
 * so server-only modules are imported dynamically inside handlers, and every handler checks
 * the caller's admin role on the server (never trusting client state).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function adminCtx(userId: string) {
  const { createCtx } = await import("@/server/outreach/ctx.server");
  const { isAdmin } = await import("@/server/outreach/admin.server");
  const ctx = await createCtx();
  if (!(await isAdmin(ctx, userId))) throw new Error("Forbidden: only the owner/admin can do this");
  return ctx;
}
const admin = () => import("@/server/outreach/admin.server");

export const whoAmI = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { createCtx } = await import("@/server/outreach/ctx.server");
    const { isAdmin } = await admin();
    const ctx = await createCtx();
    const adminExists = (await ctx.db.rpc("admin_exists")).data === true;
    return { userId: context.userId, isAdmin: await isAdmin(ctx, context.userId), adminExists };
  });

export const claimAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ code: z.string().min(1).max(200) }))
  .handler(async ({ data, context }) => {
    const { createCtx } = await import("@/server/outreach/ctx.server");
    return (await admin()).claimAdmin(await createCtx(), context.userId, data.code);
  });

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await admin()).dashboard(await adminCtx(context.userId)));

export const getIntegrations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await admin()).integrations(await adminCtx(context.userId)));

export const testIntegration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ id: z.enum(["anthropic", "gmail", "whatsapp", "meta", "google_places", "cron"]) }),
  )
  .handler(async ({ data, context }) =>
    (await admin()).testIntegration(await adminCtx(context.userId), data.id),
  );

const AgentActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("plan") }),
  z.object({ action: z.literal("discover"), query: z.string().max(200).optional() }),
  z.object({
    action: z.enum(["research", "price", "first_touch", "quote"]),
    leadId: z.string().uuid(),
  }),
  z.object({ action: z.enum(["daily_report", "review"]) }),
]);

export const runAgent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(AgentActionSchema)
  .handler(async ({ data, context }) => {
    const ctx = await adminCtx(context.userId);
    try {
      return {
        ok: true,
        message: await (
          await admin()
        ).runAgent(ctx, data as Parameters<Awaited<ReturnType<typeof admin>>["runAgent"]>[1]),
      };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  });

export const decideApproval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      approvalId: z.string().uuid(),
      decision: z.enum(["approve", "reject"]),
      editedBody: z.string().max(5000).optional(),
      editedSubject: z.string().max(300).optional(),
      note: z.string().max(500).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const ctx = await adminCtx(context.userId);
    const { editedBody, editedSubject, note, ...rest } = data;
    return (await admin()).decideApproval(ctx, context.userId, {
      ...rest,
      ...(editedBody ? { editedBody } : {}),
      ...(editedSubject ? { editedSubject } : {}),
      ...(note ? { note } : {}),
    });
  });

export const sendManualMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      leadId: z.string().uuid(),
      channel: z.enum(["email", "whatsapp", "messenger", "instagram"]),
      subject: z.string().max(300).optional(),
      body: z.string().min(1).max(5000),
    }),
  )
  .handler(async ({ data, context }) => {
    const ctx = await adminCtx(context.userId);
    const { subject, ...rest } = data;
    return (await admin()).sendManualMessage(ctx, context.userId, {
      ...rest,
      ...(subject ? { subject } : {}),
    });
  });

export const recordPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      invoiceId: z.string().uuid(),
      amount: z.number().positive().max(10_000_000),
      method: z.string().min(1).max(50),
      reference: z.string().max(200).optional(),
      paidAt: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const ctx = await adminCtx(context.userId);
    const { reference, paidAt, ...rest } = data;
    return (await admin()).recordPayment(ctx, context.userId, {
      ...rest,
      ...(reference ? { reference } : {}),
      ...(paidAt ? { paidAt } : {}),
    });
  });

export const invoiceFromQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ quoteId: z.string().uuid() }))
  .handler(async ({ data, context }) =>
    (await admin()).invoiceFromQuote(await adminCtx(context.userId), data.quoteId),
  );

export const decideStrategy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ id: z.string().uuid(), decision: z.enum(["activate", "reject", "retire"]) }),
  )
  .handler(async ({ data, context }) =>
    (await admin()).decideStrategy(await adminCtx(context.userId), context.userId, data),
  );

export const convertEnquiry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ enquiryId: z.string().uuid() }))
  .handler(async ({ data, context }) =>
    (await admin()).convertEnquiry(await adminCtx(context.userId), data.enquiryId),
  );
