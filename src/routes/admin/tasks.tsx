import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { Check, Plus, Sparkles, Target } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getTeam } from "@/lib/outreach/admin.functions";
import {
  Badge,
  btn,
  Card,
  Empty,
  Field,
  input,
  Notice,
  PageHeader,
  useCan,
  useDb,
  useMe,
  when,
} from "@/components/admin/kit";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/tasks")({ component: TasksPage });

const SOURCE: Record<string, { label: string; icon: typeof Sparkles } | undefined> = {
  assistant: { label: "From your AI", icon: Sparkles },
  planner: { label: "From the goal plan", icon: Target },
};

function TasksPage() {
  const me = useMe();
  const canAssign = useCan("approve");
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const [showDone, setShowDone] = useState(false);
  const [adding, setAdding] = useState(false);
  const team = useQuery({ queryKey: ["team"], queryFn: () => getTeam() });
  const tasks = useDb(["tasks", scope, showDone], () => {
    let q = supabase
      .from("tasks")
      .select("id,title,details,status,priority,assignee,source,lead_id,due_at,created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (scope === "mine") q = q.eq("assignee", me.userId);
    if (!showDone) q = q.neq("status", "done");
    return q;
  });
  const names = useMemo(
    () => new Map((team.data?.directory ?? []).map((p) => [p.userId, p.name])),
    [team.data],
  );
  const [err, setErr] = useState<string | null>(null);

  async function setStatus(id: string, status: string) {
    setErr(null);
    const r = await supabase
      .from("tasks")
      .update({ status, completed_at: status === "done" ? new Date().toISOString() : null })
      .eq("id", id);
    if (r.error) setErr(r.error.message);
    await tasks.refetch();
  }

  const rows = tasks.data ?? [];
  const order = { high: 0, normal: 1, low: 2 } as Record<string, number>;
  rows.sort(
    (a, b) =>
      Number(a.status === "done") - Number(b.status === "done") ||
      (order[a.priority] ?? 1) - (order[b.priority] ?? 1),
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Tasks"
        subtitle="Your to-do list. Your AI and the goal plan can add tasks here too."
        actions={
          <button className={btn.primary} onClick={() => setAdding(!adding)}>
            <Plus className="h-4 w-4" /> Add task
          </button>
        }
      />
      {adding && (
        <AddTask
          canAssign={canAssign}
          team={team.data?.directory ?? []}
          onDone={() => {
            setAdding(false);
            void tasks.refetch();
          }}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(["mine", "all"] as const).map((s) => (
          <button
            key={s}
            className={cn(btn.outline, scope === s && "border-primary text-primary")}
            onClick={() => setScope(s)}
          >
            {s === "mine" ? "My tasks" : "Whole team"}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={showDone}
            onChange={(e) => setShowDone(e.target.checked)}
          />
          Show done
        </label>
      </div>
      {err && <Notice tone="error">{err}</Notice>}
      {!rows.length ? (
        <Empty>
          {scope === "mine"
            ? "Nothing on your list. Ask your AI what to do next, or add tasks from the goal plan on the dashboard."
            : "No team tasks yet."}
        </Empty>
      ) : (
        <ul className="space-y-2">
          {rows.map((t) => {
            const src = SOURCE[t.source];
            const mine = t.assignee === me.userId;
            return (
              <li
                key={t.id}
                className={cn(
                  "flex gap-3 rounded-2xl border border-border bg-card p-3",
                  t.status === "done" && "opacity-60",
                )}
              >
                <button
                  aria-label={t.status === "done" ? "Mark not done" : "Mark done"}
                  disabled={!mine && !canAssign}
                  onClick={() => setStatus(t.id, t.status === "done" ? "todo" : "done")}
                  className={cn(
                    "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition",
                    t.status === "done"
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-border hover:border-primary",
                  )}
                >
                  {t.status === "done" && <Check className="h-3.5 w-3.5" />}
                </button>
                <div className="min-w-0 flex-1">
                  <div
                    className={cn("text-sm font-semibold", t.status === "done" && "line-through")}
                  >
                    {t.lead_id ? (
                      <Link
                        to="/admin/leads/$id"
                        params={{ id: t.lead_id }}
                        className="hover:underline"
                      >
                        {t.title}
                      </Link>
                    ) : (
                      t.title
                    )}
                  </div>
                  {t.details && <p className="mt-0.5 text-xs text-muted-foreground">{t.details}</p>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {t.priority === "high" && <Badge tone="red">High</Badge>}
                    {t.status === "doing" && <Badge tone="blue">In progress</Badge>}
                    {src && (
                      <Badge tone="gray">
                        <src.icon className="mr-1 h-3 w-3" />
                        {src.label}
                      </Badge>
                    )}
                    {scope === "all" && (
                      <span>· {names.get(t.assignee ?? "") ?? "Unassigned"}</span>
                    )}
                    {t.due_at && (
                      <span>
                        · due{" "}
                        {new Date(t.due_at).toLocaleDateString("en-ZA", {
                          weekday: "short",
                          day: "numeric",
                          month: "short",
                        })}
                      </span>
                    )}
                    <span>· added {when(t.created_at)}</span>
                  </div>
                </div>
                {t.status === "todo" && (mine || canAssign) && (
                  <button className={btn.ghost} onClick={() => setStatus(t.id, "doing")}>
                    Start
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function AddTask({
  canAssign,
  team,
  onDone,
}: {
  canAssign: boolean;
  team: { userId: string; name: string }[];
  onDone: () => void;
}) {
  const me = useMe();
  const [f, setF] = useState({
    title: "",
    details: "",
    priority: "normal",
    assignee: me.userId,
    due: "",
  });
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await supabase.from("tasks").insert({
      title: f.title.trim(),
      details: f.details.trim() || null,
      priority: f.priority,
      assignee: f.assignee,
      created_by: me.userId,
      due_at: f.due ? new Date(f.due).toISOString() : null,
    });
    if (r.error) return setErr(r.error.message);
    onDone();
  }
  return (
    <Card title="New task">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="What needs doing?">
          <input
            className={input}
            required
            maxLength={200}
            value={f.title}
            onChange={(e) => setF({ ...f, title: e.target.value })}
          />
        </Field>
        <Field label="Details">
          <input
            className={input}
            value={f.details}
            onChange={(e) => setF({ ...f, details: e.target.value })}
          />
        </Field>
        <Field label="Priority">
          <select
            className={input}
            value={f.priority}
            onChange={(e) => setF({ ...f, priority: e.target.value })}
          >
            <option value="high">High</option>
            <option value="normal">Normal</option>
            <option value="low">Low</option>
          </select>
        </Field>
        <Field label="Due">
          <input
            className={input}
            type="date"
            value={f.due}
            onChange={(e) => setF({ ...f, due: e.target.value })}
          />
        </Field>
        {canAssign && (
          <Field label="Assign to">
            <select
              className={input}
              value={f.assignee}
              onChange={(e) => setF({ ...f, assignee: e.target.value })}
            >
              {team.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.userId === me.userId ? `${p.name} (me)` : p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {err && (
          <div className="sm:col-span-2">
            <Notice tone="error">{err}</Notice>
          </div>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <button className={btn.primary}>Save task</button>
          <button type="button" className={btn.outline} onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </Card>
  );
}
