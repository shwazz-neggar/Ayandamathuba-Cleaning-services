/** Dashboard card for the active profit goal: progress, honest outlook and ranked actions. */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { ListPlus, Target } from "lucide-react";
import { getGoal, goalToTasks, setGoal } from "@/lib/outreach/admin.functions";
import { nextMonday } from "@/lib/outreach/goal";
import { Badge, btn, Card, Field, input, money, useAction, useCan } from "./kit";
import { cn } from "@/lib/utils";

const OUTLOOK: Record<
  string,
  { label: string; tone: "green" | "blue" | "amber" | "red" | "gray" }
> = {
  achieved: { label: "Reached", tone: "green" },
  on_track: { label: "On track", tone: "green" },
  stretch: { label: "Possible, but tight", tone: "amber" },
  unlikely: { label: "Unlikely as things stand", tone: "red" },
  ended: { label: "Deadline passed", tone: "gray" },
};

const WHO: Record<string, string> = { sales: "Sales", finance: "Finance", owner: "Owner" };

export function GoalCard() {
  const q = useQuery({ queryKey: ["goal"], queryFn: () => getGoal(), refetchInterval: 60_000 });
  const canSet = useCan("approve");
  const [editing, setEditing] = useState(false);
  const { run, busy, view } = useAction();
  const g = q.data?.goal;
  const p = q.data?.plan;

  if (q.isLoading) return null;
  if (!g || !p || editing)
    return canSet ? (
      <GoalForm onDone={() => setEditing(false)} canCancel={!!g} />
    ) : (
      <Card title="Profit goal">
        <p className="text-sm text-muted-foreground">
          No goal set yet. The owner or a manager can set one here.
        </p>
      </Card>
    );

  const m = (n: number) => money(n, p.currency);
  const deadline = new Date(g.deadline).toLocaleString("en-ZA", {
    weekday: "long",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  const o = OUTLOOK[p.feasibility]!;
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <Target className="h-4 w-4 text-primary" /> {g.title}
        </span>
      }
      action={
        <span className="flex items-center gap-2">
          <Badge tone={o.tone}>{o.label}</Badge>
          {canSet && (
            <button className={btn.ghost} onClick={() => setEditing(true)}>
              Change
            </button>
          )}
        </span>
      }
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-display text-2xl font-semibold">
          {m(p.realized)}{" "}
          <span className="text-base text-muted-foreground">of {m(p.target)} profit</span>
        </div>
        <div className="text-sm text-muted-foreground">
          {p.daysLeft > 0 ? `${p.daysLeft} days left · ${deadline}` : deadline}
        </div>
      </div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${p.progressPct}%` }}
        />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-xl bg-muted/60 p-2">
          <div className="font-semibold text-foreground">{m(p.gap)}</div>still needed
        </div>
        <div className="rounded-xl bg-muted/60 p-2">
          <div className="font-semibold text-foreground">{m(p.weighted)}</div>expected from pipeline
        </div>
        <div className="rounded-xl bg-muted/60 p-2">
          <div className="font-semibold text-foreground">{m(p.warm)}</div>if warm deals close
        </div>
      </div>
      <p className="mt-3 text-sm">{p.summary}</p>
      {p.bestMarket && p.gap > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          Best market per deal: {p.bestMarket.label} (
          {money(p.bestMarket.price, p.bestMarket.currency)} for a{" "}
          {p.bestMarket.service.toLowerCase()}, ≈{m(p.bestMarket.profitInGoal)} profit).
          {p.cold &&
            ` Cold outreach alone would need about ${p.cold.contactsNeeded} contacts (${Math.round(p.cold.replyRate * 100)}% reply × ${Math.round(p.cold.closeRate * 100)}% close${p.cold.fromHistory ? ", from your history" : ", typical rates"}).`}
        </p>
      )}
      <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Do these first
      </h3>
      <ol className="mt-2 space-y-2">
        {p.actions.map((a, i) => (
          <li key={a.key} className="flex gap-3 rounded-xl border border-border p-3">
            <span
              className={cn(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                a.priority === "high" ? "bg-primary text-primary-foreground" : "bg-muted",
              )}
            >
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                {a.leadId ? (
                  <Link to="/admin/leads/$id" params={{ id: a.leadId }} className="hover:underline">
                    {a.title}
                  </Link>
                ) : (
                  a.title
                )}
                <Badge tone="gray">{WHO[a.who]}</Badge>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">{a.detail}</p>
            </div>
            {a.value > 0 && (
              <span className="shrink-0 text-xs font-semibold text-emerald-700">≈{m(a.value)}</span>
            )}
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          className={btn.outline}
          disabled={!!busy}
          onClick={() => run("tasks", () => goalToTasks())}
        >
          <ListPlus className="h-4 w-4" /> Add these to my tasks
        </button>
        <span className="text-xs text-muted-foreground">
          Values are expected profit (deal profit × chance of closing), not promises.
        </span>
      </div>
      {view && <div className="mt-3">{view}</div>}
    </Card>
  );
}

function GoalForm({ onDone, canCancel }: { onDone: () => void; canCancel: boolean }) {
  const monday = nextMonday(new Date());
  const local = new Date(monday.getTime() - monday.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
  const [f, setF] = useState({
    title: "$3,000 profit by Monday",
    target: "3000",
    currency: "USD" as "USD" | "ZAR" | "AED",
    deadline: local,
  });
  const { run, busy, view } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await run("goal", () =>
      setGoal({
        data: {
          title: f.title,
          target: Number(f.target),
          currency: f.currency,
          deadline: new Date(f.deadline).toISOString(),
        },
      }),
    );
    if (r) onDone();
  }
  return (
    <Card title="Set a profit goal">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Goal name">
          <input
            className={input}
            value={f.title}
            onChange={(e) => setF({ ...f, title: e.target.value })}
            required
          />
        </Field>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <Field label="Profit target">
            <input
              className={input}
              type="number"
              min={1}
              value={f.target}
              onChange={(e) => setF({ ...f, target: e.target.value })}
              required
            />
          </Field>
          <Field label="Currency">
            <select
              className={input}
              value={f.currency}
              onChange={(e) => setF({ ...f, currency: e.target.value as typeof f.currency })}
            >
              <option>USD</option>
              <option>ZAR</option>
              <option>AED</option>
            </select>
          </Field>
        </div>
        <Field label="Deadline">
          <input
            className={input}
            type="datetime-local"
            value={f.deadline}
            onChange={(e) => setF({ ...f, deadline: e.target.value })}
            required
          />
        </Field>
        <div className="flex items-end gap-2">
          <button className={btn.primary} disabled={!!busy}>
            Save goal
          </button>
          {canCancel && (
            <button type="button" className={btn.outline} onClick={onDone}>
              Cancel
            </button>
          )}
        </div>
        {view && <div className="sm:col-span-2">{view}</div>}
      </form>
    </Card>
  );
}
