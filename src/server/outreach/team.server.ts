/**
 * Team positions. The owner (admin) invites co-workers by email and gives each a position;
 * the database enforces what each position may change (team_can), and every server function
 * re-checks it here before acting.
 */
import { must, type Ctx } from "./ctx.server";

export const POSITIONS = ["owner", "manager", "sales", "finance", "viewer"] as const;
export type Position = (typeof POSITIONS)[number];
export type Area = "read" | "crm" | "finance" | "approve" | "settings";

export const POSITION_INFO: Record<Position, { label: string; can: string }> = {
  owner: { label: "Owner", can: "Everything, including settings, team and high-value approvals" },
  manager: {
    label: "Manager",
    can: "Leads, outreach, quotes and invoices, routine message approvals, goals",
  },
  sales: { label: "Sales", can: "Leads, conversations and outreach; their own tasks" },
  finance: { label: "Finance", can: "Quotes, invoices and payments" },
  viewer: { label: "Viewer", can: "Read only" },
};

export async function positionOf(ctx: Ctx, userId: string): Promise<Position | null> {
  const r = await ctx.db.rpc("team_position", { _user_id: userId });
  return (r.data as Position | null) ?? null;
}

export async function can(ctx: Ctx, userId: string, area: Area): Promise<boolean> {
  const r = await ctx.db.rpc("team_can", { _user_id: userId, _area: area });
  return r.data === true;
}

export class Forbidden extends Error {}

export async function requireArea(ctx: Ctx, userId: string, area: Area): Promise<Position> {
  const position = await positionOf(ctx, userId);
  if (!position || !(await can(ctx, userId, area)))
    throw new Forbidden(
      area === "settings"
        ? "Only the owner can do this"
        : `Your position (${position ?? "not on the team"}) can't do this`,
    );
  return position;
}

/** Routine message approvals may be decided by a manager; deals, discounts, quotes, contracts, refunds and disputes only by the owner. */
export async function requireApprovalRight(
  ctx: Ctx,
  userId: string,
  approvalId: string,
): Promise<void> {
  const position = await requireArea(ctx, userId, "approve");
  if (position === "owner") return;
  const a = must(
    await ctx.db.from("approvals").select("kind").eq("id", approvalId).single(),
    "load approval",
  );
  if (a.kind !== "send_message")
    throw new Forbidden(`Only the owner can decide ${a.kind.replace("_", " ")} approvals`);
}

export async function me(ctx: Ctx, userId: string) {
  const [position, adminExists, member, user] = await Promise.all([
    positionOf(ctx, userId),
    ctx.db.rpc("admin_exists").then((r) => r.data === true),
    ctx.db.from("team_members").select("display_name").eq("user_id", userId).maybeSingle(),
    ctx.authUser(userId),
  ]);
  let invite: { position: string } | null = null;
  if (!position && user?.email && user.confirmed) {
    const r = await ctx.db
      .from("team_invites")
      .select("position,accepted_by")
      .eq("email", user.email.toLowerCase())
      .maybeSingle();
    if (r.data && !r.data.accepted_by) invite = { position: r.data.position };
  }
  return {
    userId,
    position,
    isAdmin: position === "owner",
    adminExists,
    displayName: member.data?.display_name ?? null,
    email: user?.email ?? null,
    invite,
  };
}

/** Accepts the invite sent to this user's confirmed email address. */
export async function joinTeam(
  ctx: Ctx,
  userId: string,
): Promise<{ ok: boolean; message: string }> {
  const user = await ctx.authUser(userId);
  if (!user?.email) return { ok: false, message: "Your account has no email address." };
  if (!user.confirmed)
    return { ok: false, message: "Confirm your email address first, then sign in again." };
  const email = user.email.toLowerCase();
  const inv = await ctx.db.from("team_invites").select("*").eq("email", email).maybeSingle();
  if (!inv.data || inv.data.accepted_by)
    return { ok: false, message: "There is no open invite for this email address." };
  must(
    await ctx.db.from("team_members").upsert(
      {
        user_id: userId,
        email,
        display_name: inv.data.display_name,
        position: inv.data.position,
        active: true,
      },
      { onConflict: "user_id" },
    ),
    "add team member",
  );
  must(
    await ctx.db
      .from("team_invites")
      .update({ accepted_by: userId, accepted_at: ctx.now().toISOString() })
      .eq("email", email),
    "accept invite",
  );
  return { ok: true, message: `You joined WisdomCorp as ${inv.data.position}.` };
}

export async function teamOverview(ctx: Ctx) {
  const [members, invites] = await Promise.all([
    ctx.db.from("team_members").select("*").order("created_at"),
    ctx.db.from("team_invites").select("*").is("accepted_by", null).order("created_at"),
  ]);
  return { members: must(members, "team"), invites: must(invites, "invites") };
}

export async function inviteMember(
  ctx: Ctx,
  by: string,
  i: { email: string; position: Exclude<Position, "owner">; displayName?: string },
): Promise<string> {
  const email = i.email.trim().toLowerCase();
  const existing = await ctx.db.from("team_members").select("user_id").eq("email", email);
  if (existing.data?.length) return `${email} is already on the team`;
  must(
    await ctx.db.from("team_invites").upsert(
      {
        email,
        position: i.position,
        display_name: i.displayName ?? null,
        invited_by: by,
        accepted_by: null,
        accepted_at: null,
      },
      { onConflict: "email" },
    ),
    "save invite",
  );
  return `Invited ${email} as ${i.position}`;
}

export async function updateMember(
  ctx: Ctx,
  i: {
    userId: string;
    position?: Exclude<Position, "owner">;
    active?: boolean;
    displayName?: string;
  },
): Promise<string> {
  const patch: { position?: string; active?: boolean; display_name?: string } = {};
  if (i.position) patch.position = i.position;
  if (i.active !== undefined) patch.active = i.active;
  if (i.displayName !== undefined) patch.display_name = i.displayName;
  must(await ctx.db.from("team_members").update(patch).eq("user_id", i.userId), "update member");
  return "Saved";
}

export async function cancelInvite(ctx: Ctx, email: string): Promise<string> {
  must(
    await ctx.db.from("team_invites").delete().eq("email", email.toLowerCase()),
    "cancel invite",
  );
  return "Invite cancelled";
}

/** Names of active team members, for assigning tasks. The owner is included. */
export async function teamDirectory(
  ctx: Ctx,
): Promise<{ userId: string; name: string; position: Position }[]> {
  const members = must(
    await ctx.db
      .from("team_members")
      .select("user_id,display_name,email,position")
      .eq("active", true),
    "team",
  );
  const owners = must(
    await ctx.db.from("user_roles").select("user_id").eq("role", "admin"),
    "owners",
  );
  const ownerRows = await Promise.all(
    owners.map(async (o) => {
      const u = await ctx.authUser(o.user_id);
      return {
        userId: o.user_id,
        name: u?.email?.split("@")[0] ?? "Owner",
        position: "owner" as const,
      };
    }),
  );
  return [
    ...ownerRows,
    ...members.map((m) => ({
      userId: m.user_id,
      name: m.display_name ?? m.email.split("@")[0]!,
      position: m.position as Position,
    })),
  ];
}
