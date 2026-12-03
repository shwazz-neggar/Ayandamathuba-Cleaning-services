import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { decideStrategy, getDashboard, runAgent } from "@/lib/outreach/admin.functions";
import { AGENT_PROFILES, AGENTS } from "@/lib/outreach/types";
import {
  Badge,
  btn,
  Card,
  Empty,
  Notice,
  PageHeader,
  useAction,
  useDb,
  when,
} from "@/components/admin/kit";

export const Route = createFileRoute("/admin/agents")({ component: AgentsPage });

function AgentsPage() {
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => getDashboard() });
  const strategies = useDb(["strategies"], () =>
    supabase
      .from("agent_strategies")
      .select("*")
      .in("status", ["proposed", "active"])
      .order("created_at", { ascending: false }),
  );
  const jobs = useDb(
    ["jobs-problem"],
    () =>
      supabase
        .from("jobs")
        .select("id,type,status,attempts,max_attempts,last_error,run_at,created_at")
        .in("status", ["dead", "queued", "running"])
        .order("created_at", { ascending: false })
        .limit(50),
    { refetchInterval: 20_000 },
  );
  const usage = useDb(["usage"], () =>
    supabase
      .from("api_usage")
      .select("provider,agent,operation,input_tokens,output_tokens,cost_usd,ok,error,created_at")
      .order("created_at", { ascending: false })
      .limit(50),
  );
  const { run, busy, view } = useAction();
  return (
    <div className="space-y-5">
      <PageHeader
        title="Agents"
        subtitle="Agents can suggest strategy changes. Nothing changes until you activate it, and safety rules (opt-outs, approvals, discount limits, honesty) are fixed in code — no strategy can change them."
        actions={
          <button
            className={btn.outline}
            disabled={!!busy}
            onClick={() => run("review", () => runAgent({ data: { action: "review" } }))}
          >
            {busy === "review" ? "Reviewing…" : "Ask DOOM for a review"}
          </button>
        }
      />
      {view}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {AGENTS.map((a) => {
          const p = dash.data?.agents.find((x) => x.agent === a);
          const active = strategies.data?.find((s) => s.agent === a && s.status === "active");
          return (
            <Card
              key={a}
              title={
                <span className="flex items-center gap-2">
                  <Badge tone="navy">{a}</Badge>
                </span>
              }
            >
              <div className="text-sm font-semibold">{AGENT_PROFILES[a].title}</div>
              <p className="mt-1 text-xs text-muted-foreground">{AGENT_PROFILES[a].role}</p>
              {p && (
                <div className="mt-3 border-t border-border pt-2 text-sm">
                  <div className="font-semibold">{p.metric}</div>
                  <div className="text-xs text-muted-foreground">{p.detail}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {p.actions7d} actions · {p.errors7d} errors (7 days)
                  </div>
                </div>
              )}
              {active && (
                <div className="mt-2 text-xs">
                  <Badge tone="green">Strategy</Badge> {active.title}
                </div>
              )}
            </Card>
          );
        })}
      </div>
      <Card title="Strategy proposals">
        {!strategies.data?.length ? (
          <Empty>No proposals. DOOM reviews performance weekly (or when you ask).</Empty>
        ) : (
          <ul className="space-y-3">
            {strategies.data.map((s) => (
              <li key={s.id} className="rounded-xl border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="navy">{s.agent}</Badge>
                  <span className="font-semibold">{s.title}</span>
                  <Badge tone={s.status === "active" ? "green" : "amber"}>{s.status}</Badge>
                  <span className="text-xs text-muted-foreground">{when(s.created_at)}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap">{s.guidance}</p>
                {s.rationale && (
                  <p className="mt-1 text-xs text-muted-foreground">Why: {s.rationale}</p>
                )}
                <div className="mt-2 flex gap-2">
                  {s.status === "proposed" && (
                    <button
                      className={btn.primary}
                      disabled={!!busy}
                      onClick={() =>
                        run(s.id, () =>
                          decideStrategy({ data: { id: s.id, decision: "activate" } }),
                        )
                      }
                    >
                      Activate
                    </button>
                  )}
                  {s.status === "proposed" && (
                    <button
                      className={btn.danger}
                      disabled={!!busy}
                      onClick={() =>
                        run(s.id, () => decideStrategy({ data: { id: s.id, decision: "reject" } }))
                      }
                    >
                      Reject
                    </button>
                  )}
                  {s.status === "active" && (
                    <button
                      className={btn.outline}
                      disabled={!!busy}
                      onClick={() =>
                        run(s.id, () => decideStrategy({ data: { id: s.id, decision: "retire" } }))
                      }
                    >
                      Retire
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Job queue (pending & failed)">
          {!jobs.data?.length ? (
            <Empty>Queue is empty.</Empty>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {jobs.data.map((j) => (
                <li key={j.id} className="py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="text-xs">{j.type}</code>
                    <Badge
                      tone={j.status === "dead" ? "red" : j.status === "running" ? "blue" : "gray"}
                    >
                      {j.status}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      attempt {j.attempts}/{j.max_attempts} ·{" "}
                      {j.status === "queued"
                        ? `runs ${new Date(j.run_at) > new Date() ? `at ${new Date(j.run_at).toLocaleTimeString()}` : "next tick"}`
                        : when(j.created_at)}
                    </span>
                  </div>
                  {j.last_error && (
                    <p className="mt-1 break-words text-xs text-destructive">{j.last_error}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="API usage (latest)">
          {!usage.data?.length ? (
            <Empty>No external API calls yet.</Empty>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {usage.data.map((u, idx) => (
                <li key={idx} className="flex flex-wrap items-center gap-2 py-2">
                  <Badge tone={u.ok ? "gray" : "red"}>{u.provider}</Badge>
                  <span className="flex-1">
                    {u.agent ? `${u.agent} · ` : ""}
                    {u.operation}
                    {u.error ? ` — ${u.error}` : ""}
                  </span>
                  {u.input_tokens > 0 && (
                    <span className="text-xs text-muted-foreground">
                      {u.input_tokens + u.output_tokens} tokens
                    </span>
                  )}
                  {Number(u.cost_usd) > 0 && (
                    <span className="text-xs">${Number(u.cost_usd).toFixed(4)}</span>
                  )}
                  <span className="text-xs text-muted-foreground">{when(u.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2">
            <Notice tone="info">
              AI costs are estimates from token counts. Google Places calls are billed by Google per
              request.
            </Notice>
          </div>
        </Card>
      </div>
    </div>
  );
}
