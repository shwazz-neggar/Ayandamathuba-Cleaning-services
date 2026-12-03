/**
 * Server functions for the Command Centre. This file is bundled for the browser too, so
 * server-only modules are imported dynamically inside handlers, and every handler checks the
 * caller's team position on the server (never trusting client state).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type Area = "read" | "crm" | "finance" | "approve" | "settings";

/** Server context for a team member whose position allows `area`. */
async function teamCtx(userId: string, area: Area) {
  const { createCtx } = await import("@/server/outreach/ctx.server");
  const { requireArea } = await import("@/server/outreach/team.server");
  const ctx = await createCtx();
  const position = await requireArea(ctx, userId, area);
  return Object.assign(ctx, { position });
}
const adminCtx = (userId: string) => teamCtx(userId, "settings");
const admin = () => import("@/server/outreach/admin.server");
const team = () => import("@/server/outreach/team.server");

export const whoAmI = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { createCtx } = await import("@/server/outreach/ctx.server");
    return (await team()).me(await createCtx(), context.userId);
  });

export const joinTeam = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { createCtx } = await import("@/server/outreach/ctx.server");
    return (await team()).joinTeam(await createCtx(), context.userId);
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
  .handler(async ({ context }) => (await admin()).dashboard(await teamCtx(context.userId, "read")));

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
    // Lead-level work is CRM; searching, planning and reviews spend money or steer the team.
    const area: Area = "leadId" in data ? "crm" : "approve";
    const ctx = await teamCtx(context.userId, area);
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
    const ctx = await teamCtx(context.userId, "approve");
    await (await team()).requireApprovalRight(ctx, context.userId, data.approvalId);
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
    const ctx = await teamCtx(context.userId, "crm");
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
    const ctx = await teamCtx(context.userId, "finance");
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
    (await admin()).invoiceFromQuote(await teamCtx(context.userId, "finance"), data.quoteId),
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
    (await admin()).convertEnquiry(await teamCtx(context.userId, "crm"), data.enquiryId),
  );

// ───────────────────────── Team ─────────────────────────
const PositionSchema = z.enum(["manager", "sales", "finance", "viewer"]);

export const getTeam = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = await teamCtx(context.userId, "read");
    const t = await team();
    const [overview, directory] = await Promise.all([t.teamOverview(ctx), t.teamDirectory(ctx)]);
    return { ...overview, directory, canManage: ctx.position === "owner" };
  });

export const inviteMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      email: z.string().email().max(200),
      position: PositionSchema,
      displayName: z.string().max(80).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const ctx = await adminCtx(context.userId);
    const { displayName, ...rest } = data;
    return (await team()).inviteMember(ctx, context.userId, {
      ...rest,
      ...(displayName ? { displayName } : {}),
    });
  });

export const updateMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      userId: z.string().uuid(),
      position: PositionSchema.optional(),
      active: z.boolean().optional(),
      displayName: z.string().max(80).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const ctx = await adminCtx(context.userId);
    return (await team()).updateMember(ctx, {
      userId: data.userId,
      ...(data.position ? { position: data.position } : {}),
      ...(data.active !== undefined ? { active: data.active } : {}),
      ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
    });
  });

export const cancelInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ email: z.string().email().max(200) }))
  .handler(async ({ data, context }) =>
    (await team()).cancelInvite(await adminCtx(context.userId), data.email),
  );

// ───────────────────────── Personal assistant ─────────────────────────
const assistant = () => import("@/server/outreach/assistant.server");

export const getAssistant = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = await teamCtx(context.userId, "read");
    const a = await assistant();
    const [profile, history] = await Promise.all([
      a.getAssistant(ctx, context.userId),
      a.assistantHistory(ctx, context.userId),
    ]);
    return { profile, history, aiReady: !!ctx.env["ANTHROPIC_API_KEY"] };
  });

export const nameAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      name: z.string().min(1).max(40),
      personality: z.enum(["direct", "friendly", "detailed"]),
    }),
  )
  .handler(async ({ data, context }) =>
    (await assistant()).nameAssistant(await teamCtx(context.userId, "read"), context.userId, data),
  );

export const askAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ text: z.string().min(1).max(4000) }))
  .handler(async ({ data, context }) => {
    const ctx = await teamCtx(context.userId, "read");
    const { teamDirectory } = await team();
    const me = (await teamDirectory(ctx)).find((p) => p.userId === context.userId);
    try {
      return {
        ok: true as const,
        ...(await (
          await assistant()
        ).assistantChat(
          ctx,
          { id: context.userId, position: ctx.position, name: me?.name ?? "you" },
          data.text,
        )),
      };
    } catch (e) {
      return { ok: false as const, reply: e instanceof Error ? e.message : String(e), tools: [] };
    }
  });

export const clearAssistantChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    (await assistant()).clearHistory(await teamCtx(context.userId, "read"), context.userId),
  );

// ───────────────────────── Goals & tasks ─────────────────────────
const goals = () => import("@/server/outreach/goal.server");

export const getGoal = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await goals()).goalView(await teamCtx(context.userId, "read")));

export const setGoal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      title: z.string().min(1).max(120),
      target: z.number().positive().max(100_000_000),
      currency: z.enum(["ZAR", "USD", "AED"]),
      deadline: z.string().datetime({ offset: true }),
    }),
  )
  .handler(async ({ data, context }) =>
    (await goals()).setGoal(await teamCtx(context.userId, "approve"), context.userId, data),
  );

export const goalToTasks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    (await goals()).planToTasks(await teamCtx(context.userId, "read"), context.userId),
  );

// ───────────────────────── Gmail connection ─────────────────────────
const gmail = () => import("@/server/outreach/gmail-connect.server");

export const getGmailConnection = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await gmail()).gmailConnection(await adminCtx(context.userId)));

export const startGmailConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ origin: z.string().url().max(200) }))
  .handler(async ({ data, context }) =>
    (await gmail()).gmailConnectStart(await adminCtx(context.userId), context.userId, data.origin),
  );

export const disconnectGmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await gmail()).gmailDisconnect(await adminCtx(context.userId)));
