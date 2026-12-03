import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Copy, UserPlus } from "lucide-react";
import { cancelInvite, getTeam, inviteMember, updateMember } from "@/lib/outreach/admin.functions";
import {
  Badge,
  btn,
  Card,
  Empty,
  Field,
  input,
  Notice,
  PageHeader,
  POSITION_LABEL,
  useAction,
  when,
  type Position,
} from "@/components/admin/kit";

export const Route = createFileRoute("/admin/team")({ component: TeamPage });

const ROLES: { id: Exclude<Position, "owner">; can: string }[] = [
  { id: "manager", can: "Leads, outreach, quotes and invoices, routine approvals, goals" },
  { id: "sales", can: "Leads, conversations and outreach, their own tasks" },
  { id: "finance", can: "Quotes, invoices and payments" },
  { id: "viewer", can: "Can look, can't change anything" },
];

function TeamPage() {
  const q = useQuery({ queryKey: ["team"], queryFn: () => getTeam() });
  const { run, busy, view } = useAction();
  const canManage = !!q.data?.canManage;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Team"
        subtitle="Everyone gets their own login, position and personal AI. Positions decide what each person can change."
      />
      {view}
      {q.error && <Notice tone="error">{(q.error as Error).message}</Notice>}
      {canManage && <Invite />}
      <Card title="Positions">
        <ul className="grid gap-2 sm:grid-cols-2">
          <li className="rounded-xl border border-border p-3 text-sm">
            <div className="font-semibold">Owner</div>
            <div className="text-xs text-muted-foreground">
              Everything, including settings, the team, and approving deals, discounts, quotes,
              contracts, refunds and disputes
            </div>
          </li>
          {ROLES.map((r) => (
            <li key={r.id} className="rounded-xl border border-border p-3 text-sm">
              <div className="font-semibold">{POSITION_LABEL[r.id]}</div>
              <div className="text-xs text-muted-foreground">{r.can}</div>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Members">
        <ul className="divide-y divide-border">
          {(q.data?.directory ?? [])
            .filter((p) => p.position === "owner")
            .map((p) => (
              <li key={p.userId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="font-semibold">{p.name}</span>
                <Badge tone="navy">Owner</Badge>
              </li>
            ))}
          {(q.data?.members ?? []).map((m) => (
            <li
              key={m.user_id}
              className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm"
            >
              <div className="min-w-0">
                <div className="font-semibold">{m.display_name ?? m.email}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {m.email} · joined {when(m.created_at)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {!m.active && <Badge tone="red">Removed</Badge>}
                {canManage ? (
                  <>
                    <select
                      className={`${input} w-auto py-1`}
                      value={m.position}
                      disabled={!!busy}
                      aria-label={`Position for ${m.email}`}
                      onChange={(e) =>
                        run(m.user_id, () =>
                          updateMember({
                            data: {
                              userId: m.user_id,
                              position: e.target.value as Exclude<Position, "owner">,
                            },
                          }),
                        )
                      }
                    >
                      {ROLES.map((r) => (
                        <option key={r.id} value={r.id}>
                          {POSITION_LABEL[r.id]}
                        </option>
                      ))}
                    </select>
                    <button
                      className={m.active ? btn.danger : btn.outline}
                      disabled={!!busy}
                      onClick={() =>
                        run(m.user_id, () =>
                          updateMember({ data: { userId: m.user_id, active: !m.active } }),
                        )
                      }
                    >
                      {m.active ? "Remove" : "Restore"}
                    </button>
                  </>
                ) : (
                  <Badge tone="blue">{POSITION_LABEL[m.position as Position] ?? m.position}</Badge>
                )}
              </div>
            </li>
          ))}
        </ul>
        {!q.data?.members.length && (
          <div className="mt-2">
            <Empty>No co-workers yet{canManage ? ". Invite someone above." : "."}</Empty>
          </div>
        )}
      </Card>
      {!!q.data?.invites.length && (
        <Card title="Waiting to join">
          <ul className="divide-y divide-border">
            {q.data.invites.map((i) => (
              <li
                key={i.email}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <span>
                  {i.display_name ? `${i.display_name} · ` : ""}
                  {i.email} <Badge tone="gray">{POSITION_LABEL[i.position as Position]}</Badge>
                </span>
                {canManage && (
                  <button
                    className={btn.ghost}
                    onClick={() => run(i.email, () => cancelInvite({ data: { email: i.email } }))}
                  >
                    Cancel invite
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Invite() {
  const [f, setF] = useState({
    email: "",
    name: "",
    position: "sales" as Exclude<Position, "owner">,
  });
  const [sent, setSent] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { run, busy, view } = useAction();
  const link = typeof window !== "undefined" ? `${window.location.origin}/admin` : "/admin";
  const message = sent
    ? `Hi${f.name ? ` ${f.name}` : ""}, I've added you to the WisdomCorp team as ${POSITION_LABEL[f.position]}. Create your account with ${sent} at ${link}, confirm your email, then sign in and press "Join the team".`
    : "";
  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await run("invite", () =>
      inviteMember({
        data: {
          email: f.email.trim(),
          position: f.position,
          ...(f.name.trim() ? { displayName: f.name.trim() } : {}),
        },
      }),
    );
    if (r) setSent(f.email.trim().toLowerCase());
  }
  return (
    <Card title="Invite a co-worker">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto]">
        <Field label="Their email">
          <input
            className={input}
            type="email"
            required
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
        </Field>
        <Field label="Name">
          <input
            className={input}
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </Field>
        <Field label="Position">
          <select
            className={input}
            value={f.position}
            onChange={(e) => setF({ ...f, position: e.target.value as typeof f.position })}
          >
            {ROLES.map((r) => (
              <option key={r.id} value={r.id}>
                {POSITION_LABEL[r.id]}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-end">
          <button className={btn.primary} disabled={!!busy}>
            <UserPlus className="h-4 w-4" /> Invite
          </button>
        </div>
      </form>
      {view && <div className="mt-3">{view}</div>}
      {sent && (
        <div className="mt-3 rounded-xl border border-border bg-muted/50 p-3 text-sm">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Send them this message
          </p>
          <p>{message}</p>
          <button
            className={`${btn.outline} mt-2`}
            onClick={async () => {
              await navigator.clipboard.writeText(message);
              setCopied(true);
            }}
          >
            <Copy className="h-4 w-4" /> {copied ? "Copied" : "Copy message"}
          </button>
        </div>
      )}
    </Card>
  );
}
