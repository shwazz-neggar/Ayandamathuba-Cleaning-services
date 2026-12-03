import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { BellRing, Play } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getDashboard, runAgent } from "@/lib/outreach/admin.functions";
import { AGENT_PROFILES, MODE_INFO, type AgentName, type Mode } from "@/lib/outreach/types";
import {
  Badge,
  btn,
  Card,
  Empty,
  Notice,
  money,
  PageHeader,
  Stat,
  useAction,
  useCan,
  useDb,
  when,
} from "@/components/admin/kit";
import { GoalCard } from "@/components/admin/goal-card";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/")({ component: Dashboard });

const AGENT_TONE: Record<string, "navy" | "blue" | "green" | "amber" | "gray" | "red"> = {
  DOOM: "navy",
  ZOE: "blue",
  AXL: "green",
  JJ: "amber",
  JONES: "gray",
  SYSTEM: "red",
};

function Dashboard() {
  const dash = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => getDashboard(),
    refetchInterval: 30_000,
  });
  const settings = useDb(["settings"], () =>
    supabase.from("outreach_settings").select("operating_mode,agents_active").eq("id", 1).single(),
  );
  const activity = useDb(
    ["activity"],
    () =>
      supabase
        .from("agent_activity")
        .select("id,agent,action,summary,level,lead_id,created_at")
        .order("created_at", { ascending: false })
        .limit(40),
    { refetchInterval: 10_000 },
  );
  const cron = useDb(
    ["cron-status"],
    () =>
      supabase
        .from("integration_status")
        .select("status,detail,checked_at")
        .eq("provider", "cron")
        .maybeSingle(),
    { refetchInterval: 60_000 },
  );
  const { run, busy, view } = useAction();
  const [perm, setPerm] = useState(
    typeof Notification !== "undefined" ? Notification.permission : "unsupported",
  );
  const k = dash.data?.kpis;
  const rand = (n: number) => money(n, k?.currency ?? "ZAR");
  const canRun = useCan("approve");
  const mode = settings.data?.operating_mode as Mode | undefined;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard"
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {mode && (
              <Badge
                tone={mode === "autonomous" ? "green" : mode === "supervised" ? "blue" : "gray"}
              >
                {MODE_INFO[mode].label}
              </Badge>
            )}
            {settings.data &&
              (settings.data.agents_active ? (
                <Badge tone="green">Agents on</Badge>
              ) : (
                <Badge tone="red">Agents paused</Badge>
              ))}
            <span>
              Scheduler: {cron.data ? `last run ${when(cron.data.checked_at)}` : "has not run yet"}
            </span>
          </span>
        }
        actions={
          <>
            {perm === "default" && (
              <button
                className={btn.outline}
                onClick={async () => setPerm(await Notification.requestPermission())}
              >
                <BellRing className="h-4 w-4" /> Enable alerts
              </button>
            )}
            {canRun && (
              <button
                className={btn.primary}
                disabled={!!busy}
                onClick={() => run("plan", () => runAgent({ data: { action: "plan" } }))}
              >
                <Play className="h-4 w-4" /> {busy === "plan" ? "Working…" : "Run agents now"}
              </button>
            )}
          </>
        }
      />
      {view}
      {dash.error && <Notice tone="error">{(dash.error as Error).message}</Notice>}
      <GoalCard />
      {k && k.pendingApprovals > 0 && canRun && (
        <Notice tone="warn">
          <Link to="/admin/approvals" className="font-semibold underline">
            {k.pendingApprovals} item{k.pendingApprovals > 1 ? "s" : ""} waiting for your approval
          </Link>
        </Notice>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat
          label="Leads found today"
          value={k?.leadsFoundToday ?? "…"}
          hint={k ? `${k.leadsTotal} total` : undefined}
        />
        <Stat label="Qualified" value={k?.qualified ?? "…"} />
        <Stat label="Messages sent today" value={k?.messagesSentToday ?? "…"} />
        <Stat
          label="Replies"
          value={k ? k.replied + k.interested : "…"}
          hint={k ? `${k.replyRate}% reply rate` : undefined}
        />
        <Stat label="Negotiating" value={k?.negotiating ?? "…"} />
        <Stat
          label="Won"
          value={k?.won ?? "…"}
          hint={k ? `${k.conversionRate}% conversion` : undefined}
          tone="good"
        />
        <Stat
          label="Pipeline value"
          value={k ? rand(k.pipelineValue) : "…"}
          hint="Estimates from JONES"
        />
        <Stat label="Invoiced" value={k ? rand(k.revenueWon) : "…"} />
        <Stat label="Collected" value={k ? rand(k.revenueCollected) : "…"} tone="good" />
        <Stat
          label="Outstanding"
          value={k ? rand(k.outstanding) : "…"}
          tone={k && k.outstanding > 0 ? "warn" : undefined}
        />
        <Stat label="AI cost this month" value={k ? `$${k.aiCostMonthUsd.toFixed(2)}` : "…"} />
        <Stat
          label="Failed jobs"
          value={k?.failedJobs ?? "…"}
          tone={k && k.failedJobs > 0 ? "warn" : undefined}
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <Card
          title="Live agent activity"
          action={<span className="text-xs text-muted-foreground">updates every 10s</span>}
        >
          {!activity.data?.length ? (
            <Empty>
              No agent activity yet. Configure the Command Centre, switch agents on, then press “Run
              agents now”.
            </Empty>
          ) : (
            <ul className="divide-y divide-border">
              {activity.data.map((a) => (
                <li key={a.id} className="flex gap-3 py-2.5 text-sm">
                  <Badge tone={AGENT_TONE[a.agent] ?? "gray"}>{a.agent}</Badge>
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "break-words",
                        a.level === "error"
                          ? "text-destructive"
                          : a.level === "warn"
                            ? "text-amber-700"
                            : "text-foreground",
                      )}
                    >
                      {a.lead_id ? (
                        <Link
                          to="/admin/leads/$id"
                          params={{ id: a.lead_id }}
                          className="hover:underline"
                        >
                          {a.summary}
                        </Link>
                      ) : (
                        a.summary
                      )}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {when(a.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Agents this week">
          <ul className="space-y-3">
            {(dash.data?.agents ?? []).map((a) => (
              <li key={a.agent} className="rounded-xl border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Badge tone={AGENT_TONE[a.agent]}>{a.agent}</Badge>
                    <span className="text-xs text-muted-foreground">
                      {AGENT_PROFILES[a.agent as AgentName].title}
                    </span>
                  </span>
                  {a.errors7d > 0 && <Badge tone="red">{a.errors7d} errors</Badge>}
                </div>
                <div className="mt-1.5 text-sm font-semibold">{a.metric}</div>
                <div className="text-xs text-muted-foreground">{a.detail}</div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
