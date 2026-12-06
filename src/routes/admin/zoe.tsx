import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity,
  Bell,
  Brain,
  Check,
  ChevronRight,
  Mic,
  MicOff,
  Send,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import {
  getZoeOverview,
  zoeAddMemory,
  zoeCommand,
  zoeDecide,
  zoeDecideMemory,
  zoeFeedback,
} from "@/lib/outreach/zoe.functions";
import {
  CORE_COPY,
  deriveCoreState,
  ZOE_EXAMPLES,
  ZOE_MODULE_IDS,
  ZOE_MODULES,
  type InsightRow,
  type ZoeModule,
} from "@/lib/outreach/zoe";
import { canDo, money, useDb, useMe, when } from "@/components/admin/kit";
import { coreColor, ListeningBars, ZoeCore } from "@/components/admin/zoe/ZoeCore";
import { useSpeechInput, useSpeechOutput } from "@/components/admin/zoe/useVoice";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/zoe")({
  head: () => ({ meta: [{ title: "Z.O.E — WisdomCorp" }] }),
  component: ZoePage,
});

type Op = Database["public"]["Tables"]["zoe_operations"]["Row"];
type Ev = Database["public"]["Tables"]["zoe_events"]["Row"];
type Lesson = Database["public"]["Tables"]["zoe_memory"]["Row"];
type Held = { tool: string; label: string; area: string };

const glass = "zoe-glass rounded-2xl";
const eyebrow = "font-mono text-[11px] uppercase tracking-[0.16em] text-[#8FA3D1]";
const btnMain =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#155EEF] to-[#6D4CFF] px-5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50";
const btnLine =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#7CA0FF]/30 px-3.5 text-sm text-slate-100 transition hover:border-[#38BDF8] hover:text-white disabled:opacity-50";

const STATUS_COLUMNS = [
  {
    id: "queued",
    label: "Queued",
    color: "#8B6CFF",
    empty: "Nothing queued or waiting for approval.",
  },
  {
    id: "active",
    label: "Active",
    color: "#38BDF8",
    empty: "Z.O.E isn't running anything right now.",
  },
  { id: "completed", label: "Completed", color: "#34D399", empty: "No completed operations yet." },
  { id: "failed", label: "Failed", color: "#FF7A6B", empty: "No failures." },
] as const;

const LABELS: Record<string, string> = {
  google_places: "Google Places",
  manual: "Added by hand",
  enquiry: "Website enquiry",
  inbound: "Contacted us",
  import: "Imported",
  email: "Email",
  whatsapp: "WhatsApp",
  messenger: "Messenger",
  instagram: "Instagram",
  first_touch: "First message",
  followup: "Follow-up",
  reply: "Reply",
  lead_source: "Lead sources",
  outreach: "Outreach",
  communication: "Communication",
  conversion: "Conversion",
  team: "Team",
  business: "Business",
  preference: "Preference",
};
const label = (k: string) => LABELS[k] ?? k;

function useRealtime() {
  const qc = useQueryClient();
  const [live, setLive] = useState(false);
  useEffect(() => {
    const sb = supabase as unknown as {
      channel?: (n: string) => {
        on: (...a: unknown[]) => unknown;
        subscribe: (cb: (s: string) => void) => unknown;
      };
      removeChannel?: (c: unknown) => void;
    };
    if (typeof sb.channel !== "function") return;
    let ch: unknown = null;
    try {
      const c = sb.channel("zoe-live") as unknown as {
        on: (e: string, f: Record<string, string>, cb: () => void) => typeof c;
        subscribe: (cb: (s: string) => void) => unknown;
      };
      ch = c
        .on("postgres_changes", { event: "*", schema: "public", table: "zoe_operations" }, () =>
          qc.invalidateQueries({ queryKey: ["zoe-ops"] }),
        )
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "zoe_events" }, () =>
          qc.invalidateQueries({ queryKey: ["zoe-events"] }),
        )
        .subscribe((s) => setLive(s === "SUBSCRIBED"));
    } catch {
      setLive(false);
    }
    return () => {
      if (ch && sb.removeChannel) sb.removeChannel(ch);
    };
  }, [qc]);
  return live;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function ZoePage() {
  const me = useMe();
  const qc = useQueryClient();
  const canApprove = canDo(me.position, "approve");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [voiceOn, setVoiceOn] = useState(false);
  const [flash, setFlash] = useState<"completed" | "error" | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const live = useRealtime();

  const overview = useQuery({
    queryKey: ["zoe-overview"],
    queryFn: () => getZoeOverview(),
    refetchInterval: 30_000,
  });
  const poll = busy ? 1500 : 8000;
  const ops = useDb(
    ["zoe-ops"],
    () =>
      supabase
        .from("zoe_operations")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(80),
    { refetchInterval: poll },
  );
  const events = useDb(
    ["zoe-events"],
    () => supabase.from("zoe_events").select("*").order("id", { ascending: false }).limit(200),
    { refetchInterval: poll },
  );
  const agentActivity = useDb(
    ["zoe-agent-activity"],
    () =>
      supabase
        .from("agent_activity")
        .select("id,agent,action,summary,level,created_at")
        .order("created_at", { ascending: false })
        .limit(25),
    { refetchInterval: 15_000 },
  );
  const alerts = useDb(
    ["zoe-alerts"],
    () =>
      supabase
        .from("notifications")
        .select("id,title,body,priority,created_at")
        .is("read_at", null)
        .order("created_at", { ascending: false })
        .limit(5),
    { refetchInterval: 20_000 },
  );

  const tts = useSpeechOutput();
  const mic = useSpeechInput((text) => void run(text));

  const opList = useMemo(() => (ops.data ?? []) as Op[], [ops.data]);
  const evList = useMemo(() => (events.data ?? []) as Ev[], [events.data]);
  const latestEvent = (opId: string) => evList.find((e) => e.operation_id === opId);
  const activeOps = opList.filter((o) => o.status === "active");
  const toolsRunning = activeOps.some((o) => latestEvent(o.id)?.kind === "tool");
  const core = deriveCoreState({
    listening: mic.listening,
    speaking: tts.speaking,
    awaitingReply: busy,
    toolsRunning,
    flash,
  });

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), flash === "completed" ? 2600 : 9000);
    return () => clearTimeout(t);
  }, [flash]);

  async function run(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    tts.stop();
    setDraft("");
    setBusy(true);
    setFlash(null);
    setLastError(null);
    setTimeout(() => void qc.invalidateQueries({ queryKey: ["zoe-ops"] }), 400);
    try {
      const r = await zoeCommand({ data: { text: t } });
      setFlash(r.ok ? "completed" : "error");
      if (!r.ok) setLastError(r.message);
      if (voiceOn && r.message) tts.speak(r.message);
    } catch (e) {
      setFlash("error");
      setLastError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      await qc.invalidateQueries({ queryKey: ["zoe-ops"] });
      await qc.invalidateQueries({ queryKey: ["zoe-events"] });
      await qc.invalidateQueries({ queryKey: ["zoe-overview"] });
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void run(draft);
  }

  function toggleMic() {
    if (mic.listening) return mic.stop();
    if (tts.speaking) tts.stop(); // interrupt her and listen
    mic.start();
  }

  function brief(text: string) {
    setDraft(text);
    inputRef.current?.focus();
  }

  const ov = overview.data;
  const name = me.displayName ?? me.email?.split("@")[0] ?? "there";
  const mine = opList.filter((o) => o.created_by === me.userId);
  const conversation = mine.slice(0, 8).reverse();
  const awaiting = opList.filter((o) => o.status === "queued" && o.needs_approval);
  const people = ov?.people ?? [];
  const sel = opList.find((o) => o.id === selected) ?? null;
  const setupMissing = ops.error && /zoe_operations/i.test((ops.error as Error).message);

  return (
    <div className="-m-4 min-h-screen overflow-hidden bg-[#050B1E] text-slate-100 sm:-m-6 lg:-m-8">
      <div className="relative">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(1100px 600px at 50% -10%, rgb(21 94 239 / .22), transparent 60%), radial-gradient(800px 520px at 100% 25%, rgb(124 92 255 / .14), transparent 60%), radial-gradient(700px 500px at 0% 60%, rgb(56 189 248 / .08), transparent 60%)",
          }}
        />
        <div className="relative mx-auto flex max-w-[1360px] flex-col gap-5 p-4 sm:gap-6 sm:p-6 lg:p-8">
          {/* Top strip */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#155EEF] to-[#6D4CFF]">
                <Brain className="h-5 w-5 text-white" aria-hidden />
              </span>
              <div>
                <div className="font-display text-base font-semibold tracking-wide">Z.O.E</div>
                <div className={eyebrow}>Zonal Operations &amp; Execution</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <Chip ok={ov?.connections.ai} label="Claude AI" />
              <Chip ok={ov?.connections.places} label="Google Places" />
              <Chip ok={ov?.connections.gmail} label="Gmail" />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#7CA0FF]/20 px-2.5 py-1 font-mono text-[11px] text-[#A9B8DE]">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    background: live ? "#34D399" : "#8FA3D1",
                    animation: live ? "zoe-blink 1.6s infinite" : undefined,
                  }}
                />
                {live ? "LIVE" : "AUTO-REFRESH"}
              </span>
            </div>
          </div>

          {setupMissing && (
            <Banner tone="error">
              Z.O.E's tables aren't in the database yet. Apply{" "}
              <code>drizzle/migrations/0003_zoe_command_centre.sql</code> in Supabase, then reload.
            </Banner>
          )}
          {overview.error && <Banner tone="error">{(overview.error as Error).message}</Banner>}

          {/* Hero: greeting · core · alerts */}
          <section className="grid items-stretch gap-5 lg:grid-cols-[1fr_minmax(300px,380px)_1fr]">
            <div className="order-2 flex flex-col justify-center gap-4 lg:order-1">
              <span className="font-mono text-xs tracking-[0.18em] text-[#7CC4FF]">
                {new Date()
                  .toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long" })
                  .toUpperCase()}
              </span>
              <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
                {greeting()}, {name}.
              </h1>
              <p className="max-w-md text-[15px] leading-relaxed text-[#A9B8DE]">
                Tell me what you need. I'll plan it, run it against WisdomCorp's live data and
                report exactly what was done, what failed and what is waiting for your approval.
              </p>
              <div className={cn(glass, "p-4")}>
                <div className={eyebrow}>Operational status</div>
                <div className="mt-2 flex items-center gap-2.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{
                      background: coreColor(core),
                      boxShadow: `0 0 12px ${coreColor(core)}`,
                    }}
                  />
                  <span className="font-display text-lg font-semibold">
                    {CORE_COPY[core].label}
                  </span>
                </div>
                <p className="mt-1 text-sm text-[#A9B8DE]">
                  {core === "executing" && activeOps[0]
                    ? (latestEvent(activeOps[0].id)?.text ?? CORE_COPY[core].detail)
                    : core === "error" && lastError
                      ? lastError
                      : CORE_COPY[core].detail}
                </p>
              </div>
            </div>

            <div className="order-1 flex flex-col items-center justify-center gap-3 py-2 lg:order-2">
              <ZoeCore state={core} className="w-56 sm:w-72 lg:w-80" />
              <span
                className="font-mono text-xs tracking-[0.22em]"
                style={{ color: coreColor(core) }}
                aria-live="polite"
              >
                {CORE_COPY[core].label.toUpperCase()}
              </span>
            </div>

            <div className={cn(glass, "order-3 flex flex-col gap-2.5 p-4")}>
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-base font-semibold">
                  <Bell className="h-4 w-4 text-[#7CC4FF]" aria-hidden /> Notifications &amp; alerts
                </h2>
                <Link to="/admin/notifications" className="text-xs text-[#7CC4FF] hover:text-white">
                  All
                </Link>
              </div>
              {awaiting.length > 0 && (
                <Alert
                  color="#8B6CFF"
                  title={`${awaiting.length} Z.O.E action${awaiting.length > 1 ? "s" : ""} waiting for approval`}
                >
                  Review them in the Queued column below.
                </Alert>
              )}
              {!!ov?.kpis.pendingApprovals && (
                <Alert
                  color="#FFB347"
                  title={`${ov.kpis.pendingApprovals} message or deal approval${ov.kpis.pendingApprovals > 1 ? "s" : ""} pending`}
                >
                  <Link to="/admin/approvals" className="text-[#7CC4FF] hover:text-white">
                    Open Approvals
                  </Link>
                </Alert>
              )}
              {!!ov?.kpis.failedJobs && (
                <Alert
                  color="#FF7A6B"
                  title={`${ov.kpis.failedJobs} background job${ov.kpis.failedJobs > 1 ? "s" : ""} failed`}
                >
                  See the Agents page for the error.
                </Alert>
              )}
              {ov && !ov.connections.ai && (
                <Alert color="#FF7A6B" title="AI not connected">
                  Add ANTHROPIC_API_KEY to the app's secrets. Until then I can't run instructions.
                </Alert>
              )}
              {(
                (alerts.data ?? []) as {
                  id: string;
                  title: string;
                  body: string | null;
                  priority: string;
                  created_at: string;
                }[]
              ).map((n) => (
                <Alert
                  key={n.id}
                  color={n.priority === "high" ? "#FF7A6B" : "#38BDF8"}
                  title={n.title}
                >
                  {n.body ? `${n.body.slice(0, 110)}${n.body.length > 110 ? "…" : ""} · ` : ""}
                  {when(n.created_at)}
                </Alert>
              ))}
              {!awaiting.length &&
                !ov?.kpis.pendingApprovals &&
                !(alerts.data ?? []).length &&
                ov?.connections.ai && (
                  <p className="py-4 text-center text-sm text-[#8FA3D1]">No open alerts.</p>
                )}
            </div>
          </section>

          {/* KPIs */}
          <section
            aria-label="Key figures"
            className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"
          >
            <Kpi
              label="Active tasks"
              value={activeOps.length}
              hint={`${opList.filter((o) => o.status === "queued").length} queued`}
            />
            <Kpi
              label="Completed tasks"
              value={opList.filter((o) => o.status === "completed").length}
              hint={`${opList.filter((o) => o.status === "failed").length} failed`}
            />
            <Kpi
              label="Leads researched"
              value={ov ? ov.leadsResearched : "…"}
              hint={ov ? `${ov.leadsResearchedWeek} in the last 7 days` : undefined}
            />
            <Kpi
              label="Potential client value"
              value={ov ? money(ov.kpis.pipelineValue, ov.kpis.currency) : "…"}
              hint={
                ov
                  ? `${ov.kpis.qualified + ov.kpis.contacted + ov.kpis.replied + ov.kpis.interested + ov.kpis.negotiating} open deals`
                  : undefined
              }
            />
            <Kpi
              label="Outreach reply rate"
              value={ov ? `${ov.kpis.replyRate}%` : "…"}
              hint={ov ? `${ov.kpis.messagesSentToday} sent today · ${ov.kpis.won} won` : undefined}
            />
            <Kpi
              label="Current AI activity"
              value={activeOps[0] ? "Working" : busy ? "Thinking" : "Idle"}
              hint={activeOps[0]?.title ?? "No operation running"}
              small
            />
          </section>

          {/* Command centre */}
          <section
            className="flex flex-col gap-4 rounded-2xl border border-[#38BDF8]/30 p-4 shadow-[0_30px_80px_-40px_rgb(21_94_239/.6)] sm:p-5"
            style={{
              background: "linear-gradient(180deg, rgb(20 34 78 / .72), rgb(10 18 44 / .66))",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">Command centre</h2>
              <div className="flex flex-wrap gap-2">
                {tts.supported && (
                  <button
                    type="button"
                    className={btnLine}
                    aria-pressed={voiceOn}
                    onClick={() => {
                      if (voiceOn) tts.stop();
                      setVoiceOn(!voiceOn);
                    }}
                  >
                    {voiceOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                    Voice replies {voiceOn ? "on" : "off"}
                  </button>
                )}
                {tts.speaking && (
                  <button
                    type="button"
                    className={cn(btnLine, "border-[#FF7A6B]/50 text-[#FFB3AA]")}
                    onClick={tts.stop}
                  >
                    <X className="h-4 w-4" /> Interrupt
                  </button>
                )}
              </div>
            </div>

            <form onSubmit={submit} className="flex gap-2">
              <button
                type="button"
                onClick={toggleMic}
                disabled={!mic.supported || busy}
                aria-label={mic.listening ? "Stop listening" : "Speak an instruction"}
                title={mic.supported ? undefined : "Voice input isn't supported in this browser"}
                className={cn(
                  "flex w-14 shrink-0 items-center justify-center rounded-xl border transition disabled:opacity-40",
                  mic.listening
                    ? "border-[#5CE1FF] bg-[#5CE1FF]/20"
                    : "border-[#7CA0FF]/30 bg-[#050B1E]/70 hover:border-[#38BDF8]",
                )}
              >
                {mic.listening ? (
                  <ListeningBars />
                ) : mic.supported ? (
                  <Mic className="h-5 w-5" />
                ) : (
                  <MicOff className="h-5 w-5" />
                )}
              </button>
              <label htmlFor="zoe-command" className="sr-only">
                Instruction for Z.O.E
              </label>
              <input
                id="zoe-command"
                ref={inputRef}
                value={mic.listening ? mic.interim : draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={4000}
                autoComplete="off"
                disabled={busy}
                placeholder={
                  mic.listening
                    ? "Listening…"
                    : "Tell Z.O.E what to do, e.g. Identify businesses that need follow-ups"
                }
                className="min-h-14 min-w-0 flex-1 rounded-xl border border-[#7CA0FF]/30 bg-[#050B1E]/70 px-4 text-[15px] text-slate-100 placeholder:text-[#7083B3] focus:border-[#38BDF8] focus:outline-none focus:ring-4 focus:ring-[#38BDF8]/15"
              />
              <button
                type="submit"
                className={cn(btnMain, "min-h-14")}
                disabled={busy || !draft.trim()}
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">{busy ? "Working…" : "Run"}</span>
              </button>
            </form>
            {mic.error && (
              <p role="alert" className="text-sm text-[#FFB3AA]">
                {mic.error}
              </p>
            )}
            {!mic.supported && (
              <p className="text-xs text-[#8FA3D1]">
                Voice input needs Chrome, Edge or Safari. Typing works everywhere.
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              {ZOE_EXAMPLES.map((x) => (
                <button
                  key={x}
                  type="button"
                  onClick={() => brief(x)}
                  className="min-h-9 rounded-full border border-[#7CA0FF]/20 bg-[#050B1E]/40 px-3 text-[12.5px] text-[#C3D0F0] transition hover:border-[#38BDF8] hover:text-white"
                >
                  {x.trim().replace(/:$/, "")}
                </button>
              ))}
            </div>

            <div
              aria-live="polite"
              className="flex max-h-[520px] flex-col gap-3 overflow-y-auto pr-1"
            >
              {conversation.length === 0 && !busy && (
                <p className="py-6 text-center text-sm text-[#8FA3D1]">
                  No instructions yet. Everything you ask appears here and in the task log.
                </p>
              )}
              {conversation.map((o) => (
                <Exchange
                  key={o.id}
                  op={o}
                  latest={latestEvent(o.id)}
                  canDecide={o.created_by === me.userId || canApprove}
                  onSpeak={tts.supported ? () => tts.speak(o.result ?? o.error ?? "") : undefined}
                />
              ))}
            </div>
          </section>

          {/* Modules */}
          <section className="flex flex-col gap-3">
            <h2 className="font-display text-xl font-semibold">Intelligence modules</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {ZOE_MODULE_IDS.map((id) => (
                <ModuleCard
                  key={id}
                  id={id}
                  count={opList.filter((o) => o.module === id).length}
                  onBrief={() => brief(ZOE_MODULES[id].example)}
                />
              ))}
            </div>
          </section>

          {/* Tasks */}
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">Task operations</h2>
              <span className="text-xs text-[#8FA3D1]">
                {canApprove
                  ? "You see the whole team's operations."
                  : "You see your own operations."}{" "}
                Client contact and spending always wait for approval.
              </span>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {STATUS_COLUMNS.map((c) => {
                const rows = opList.filter((o) =>
                  c.id === "failed"
                    ? ["failed", "cancelled"].includes(o.status)
                    : o.status === c.id,
                );
                return (
                  <div
                    key={c.id}
                    className="flex min-h-40 flex-col gap-2.5 rounded-2xl border border-[#7CA0FF]/14 bg-[#0A1230]/60 p-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 font-display font-semibold">
                        <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                        {c.label}
                      </span>
                      <span className="font-mono text-xs text-[#8FA3D1]">{rows.length}</span>
                    </div>
                    {rows.length === 0 && (
                      <p className="py-2 text-[12.5px] text-[#7083B3]">{c.empty}</p>
                    )}
                    <div className="flex max-h-[420px] flex-col gap-2 overflow-y-auto">
                      {rows.map((o) => (
                        <TaskCard
                          key={o.id}
                          op={o}
                          latest={latestEvent(o.id)}
                          selected={selected === o.id}
                          onOpen={() => setSelected(selected === o.id ? null : o.id)}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            {sel && (
              <TaskDetail
                op={sel}
                events={evList.filter((e) => e.operation_id === sel.id).reverse()}
                requester={
                  sel.created_by === me.userId
                    ? "You"
                    : (people.find((p) => p.userId === sel.created_by)?.name ?? "A team member")
                }
                canDecide={sel.created_by === me.userId || canApprove}
                onClose={() => setSelected(null)}
              />
            )}
          </section>

          {/* Activity + memory */}
          <section className="grid gap-3 lg:grid-cols-5">
            <div className={cn(glass, "flex flex-col gap-2 p-4 lg:col-span-2")}>
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-base font-semibold">
                  <Activity className="h-4 w-4 text-[#7CC4FF]" aria-hidden /> Live activity
                </h2>
                <span className="font-mono text-[11px] text-[#8FA3D1]">Z.O.E + agents</span>
              </div>
              <ActivityFeed
                events={evList}
                ops={opList}
                agents={
                  (agentActivity.data ?? []) as {
                    id: number;
                    agent: string;
                    summary: string;
                    level: string;
                    created_at: string;
                  }[]
                }
              />
            </div>
            <div className="lg:col-span-3">
              <MemoryPanel canApprove={canApprove} insights={ov?.insights} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── pieces ─────────────────────────

function Chip({ ok, label: l }: { ok: boolean | undefined; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1",
        ok ? "border-emerald-400/30 text-emerald-200" : "border-[#7CA0FF]/20 text-[#A9B8DE]",
      )}
      title={ok ? `${l} connected` : `${l} not configured`}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", ok ? "bg-emerald-400" : "bg-[#7083B3]")} />
      {l}
      <span className="sr-only">{ok ? "connected" : "not configured"}</span>
    </span>
  );
}

function Banner({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className={cn(
        "rounded-xl border px-4 py-3 text-sm",
        tone === "error"
          ? "border-[#FF7A6B]/40 bg-[#FF7A6B]/10 text-[#FFD0C9]"
          : "border-[#38BDF8]/30 bg-[#38BDF8]/10",
      )}
    >
      {children}
    </div>
  );
}

function Alert({ color, title, children }: { color: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex gap-2.5 rounded-xl border border-[#7CA0FF]/10 bg-[#050B1E]/50 p-3">
      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
      <div className="min-w-0">
        <div className="text-[13px] font-semibold">{title}</div>
        {children && (
          <div className="mt-0.5 text-xs leading-relaxed text-[#A9B8DE]">{children}</div>
        )}
      </div>
    </div>
  );
}

function Kpi({
  label: l,
  value,
  hint,
  small,
}: {
  label: string;
  value: ReactNode;
  hint?: string | undefined;
  small?: boolean;
}) {
  return (
    <div className={cn(glass, "flex min-w-0 flex-col gap-1.5 p-4")}>
      <span className={eyebrow}>{l}</span>
      <span
        className={cn(
          "truncate font-display font-semibold tracking-tight",
          small ? "text-xl" : "text-2xl sm:text-[28px]",
        )}
      >
        {value}
      </span>
      {hint && <span className="truncate text-xs text-[#8FA3D1]">{hint}</span>}
    </div>
  );
}

const STATUS_TEXT: Record<string, string> = {
  queued: "Queued",
  active: "Active",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

function heldActions(op: Op): Held[] {
  return Array.isArray(op.pending_actions) ? (op.pending_actions as unknown as Held[]) : [];
}

function Exchange({
  op,
  latest,
  canDecide,
  onSpeak,
}: {
  op: Op;
  latest: Ev | undefined;
  canDecide: boolean;
  onSpeak: (() => void) | undefined;
}) {
  const failed = op.status === "failed";
  return (
    <div className="flex flex-col gap-2">
      <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-md border border-[#38BDF8]/35 bg-[#155EEF]/20 px-4 py-2.5 text-sm">
        <div className="mb-0.5 font-mono text-[10.5px] tracking-[0.14em] text-[#C9BCFF]">
          YOU · {when(op.created_at)}
        </div>
        {op.command}
      </div>
      <div
        className={cn(
          "max-w-[92%] rounded-2xl rounded-bl-md border px-4 py-3 text-sm",
          failed ? "border-[#FF7A6B]/40 bg-[#FF7A6B]/[.07]" : "border-[#7CA0FF]/16 bg-[#050B1E]/60",
        )}
      >
        <div className="mb-1 flex flex-wrap items-center gap-2 font-mono text-[10.5px] tracking-[0.14em] text-[#7CC4FF]">
          Z.O.E · {ZOE_MODULES[op.module as ZoeModule]?.name.toUpperCase() ?? op.module} ·{" "}
          {STATUS_TEXT[op.status]?.toUpperCase()}
        </div>
        {op.status === "active" || (op.status === "queued" && !op.needs_approval) ? (
          <p className="flex items-center gap-2 text-[#A9B8DE]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#38BDF8]" />
            {latest?.text ?? "Working…"}
          </p>
        ) : (
          <div className="whitespace-pre-wrap leading-relaxed text-slate-100">
            {failed
              ? (op.error ?? "This operation failed.")
              : (op.result ?? (op.status === "cancelled" ? "Declined. Nothing was run." : ""))}
          </div>
        )}
        {op.status === "queued" && op.needs_approval && (
          <ApprovalBox op={op} canDecide={canDecide} />
        )}
        {op.status === "completed" && (
          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-white/5 pt-2">
            <Feedback op={op} />
            {onSpeak && op.result && (
              <button
                type="button"
                onClick={onSpeak}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs text-[#A9B8DE] hover:text-white"
              >
                <Volume2 className="h-3.5 w-3.5" /> Read aloud
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ApprovalBox({ op, canDecide }: { op: Op; canDecide: boolean }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  async function decide(decision: "approve" | "reject") {
    setBusy(decision);
    setMsg(null);
    const r = await zoeDecide({ data: { operationId: op.id, decision } }).catch((e: Error) => ({
      ok: false as const,
      message: e.message,
    }));
    setBusy(null);
    setMsg(r.message);
    await qc.invalidateQueries();
  }
  return (
    <div className="mt-3 rounded-xl border border-[#8B6CFF]/40 bg-[#8B6CFF]/10 p-3">
      <div className="text-[13px] font-semibold text-[#DCD3FF]">
        Waiting for approval — nothing below has run
      </div>
      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] text-[#C3D0F0]">
        {heldActions(op).map((a, i) => (
          <li key={i}>{a.label}</li>
        ))}
      </ul>
      {canDecide ? (
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            className={cn(btnMain, "min-h-10 px-4")}
            disabled={!!busy}
            onClick={() => decide("approve")}
          >
            <Check className="h-4 w-4" /> {busy === "approve" ? "Running…" : "Approve & run"}
          </button>
          <button
            type="button"
            className={btnLine}
            disabled={!!busy}
            onClick={() => decide("reject")}
          >
            Decline
          </button>
        </div>
      ) : (
        <p className="mt-2 text-xs text-[#A9B8DE]">
          The person who asked, a manager or the owner can approve this.
        </p>
      )}
      {msg && <p className="mt-2 text-xs text-[#A9B8DE]">{msg}</p>}
    </div>
  );
}

function Feedback({ op }: { op: Op }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [helpful, setHelpful] = useState<boolean | null>(
    op.feedback ? op.feedback === "helpful" : null,
  );
  const [msg, setMsg] = useState<string | null>(null);
  async function send(h: boolean, n?: string) {
    setHelpful(h);
    const r = await zoeFeedback({
      data: { operationId: op.id, helpful: h, ...(n ? { note: n } : {}) },
    }).catch((e: Error) => ({ ok: false as const, message: e.message }));
    setMsg(r.message);
    if (n) {
      setOpen(false);
      setNote("");
    }
    await qc.invalidateQueries({ queryKey: ["zoe-memory"] });
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        aria-label="Helpful"
        aria-pressed={helpful === true}
        onClick={() => send(true)}
        className={cn(
          "inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/5",
          helpful === true ? "text-emerald-300" : "text-[#8FA3D1]",
        )}
      >
        <ThumbsUp className="h-4 w-4" />
      </button>
      <button
        type="button"
        aria-label="Not helpful"
        aria-pressed={helpful === false}
        onClick={() => {
          void send(false);
          setOpen(true);
        }}
        className={cn(
          "inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/5",
          helpful === false ? "text-[#FFB3AA]" : "text-[#8FA3D1]",
        )}
      >
        <ThumbsDown className="h-4 w-4" />
      </button>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="min-h-9 rounded-lg px-2 text-xs text-[#A9B8DE] hover:text-white"
        >
          Teach Z.O.E
        </button>
      )}
      {open && (
        <form
          className="flex w-full gap-2 sm:w-auto"
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim().length >= 3) void send(helpful ?? true, note.trim());
          }}
        >
          <label htmlFor={`teach-${op.id}`} className="sr-only">
            Lesson for Z.O.E
          </label>
          <input
            id={`teach-${op.id}`}
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What should she do differently?"
            className="min-h-9 min-w-0 flex-1 rounded-lg border border-[#7CA0FF]/30 bg-[#050B1E]/70 px-3 text-xs text-slate-100 placeholder:text-[#7083B3] sm:w-72"
          />
          <button type="submit" className={cn(btnLine, "min-h-9 text-xs")}>
            Save
          </button>
        </form>
      )}
      {msg && <span className="text-xs text-[#A9B8DE]">{msg}</span>}
    </div>
  );
}

function ModuleCard({ id, count, onBrief }: { id: ZoeModule; count: number; onBrief: () => void }) {
  const m = ZOE_MODULES[id];
  return (
    <div className={cn(glass, "flex flex-col gap-2.5 p-4")}>
      <div className="flex items-center justify-between">
        <span className="font-mono text-[11px] tracking-[0.16em] text-[#7CC4FF]">{m.code}</span>
        <span className="font-mono text-[11px] text-[#8FA3D1]">
          {count} operation{count === 1 ? "" : "s"}
        </span>
      </div>
      <h3 className="font-display text-base font-semibold">{m.name}</h3>
      <p className="text-[13px] leading-relaxed text-[#A9B8DE]">{m.description}</p>
      <div className="flex flex-wrap gap-1.5">
        {m.capabilities.map((c) => (
          <span
            key={c}
            className="rounded-md bg-[#38BDF8]/10 px-2 py-1 text-[11.5px] text-[#B9D8FF]"
          >
            {c}
          </span>
        ))}
      </div>
      <button type="button" onClick={onBrief} className={cn(btnLine, "mt-1 self-start")}>
        Brief Z.O.E <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

function TaskCard({
  op,
  latest,
  selected,
  onOpen,
}: {
  op: Op;
  latest: Ev | undefined;
  selected: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={selected}
      className={cn(
        "flex flex-col gap-2 rounded-xl border bg-[#14224E]/55 p-3 text-left transition hover:border-[#38BDF8]/60",
        selected
          ? "border-[#38BDF8]"
          : op.status === "failed"
            ? "border-[#FF7A6B]/40"
            : op.needs_approval
              ? "border-[#8B6CFF]/50"
              : "border-[#7CA0FF]/14",
      )}
    >
      <span className="text-[13.5px] font-semibold leading-snug">{op.title}</span>
      <span className="flex flex-wrap gap-1.5 font-mono text-[10.5px]">
        <span
          className={cn(
            "rounded px-1.5 py-0.5",
            op.priority === "high"
              ? "bg-[#FF7A6B]/15 text-[#FFC1B8]"
              : "bg-[#8B6CFF]/15 text-[#D6CCFF]",
          )}
        >
          {op.priority.toUpperCase()}
        </span>
        <span className="rounded bg-[#38BDF8]/12 px-1.5 py-0.5 text-[#B9D8FF]">
          {ZOE_MODULES[op.module as ZoeModule]?.code ?? op.module}
        </span>
        <span className="px-1 py-0.5 text-[#8FA3D1]">{op.assigned_to}</span>
        <span className="px-1 py-0.5 text-[#8FA3D1]">{when(op.created_at)}</span>
      </span>
      <span className="line-clamp-2 text-xs text-[#A9B8DE]">
        {op.needs_approval
          ? "Waiting for approval"
          : op.status === "cancelled"
            ? "Declined"
            : (latest?.text ?? "")}
      </span>
    </button>
  );
}

function TaskDetail({
  op,
  events,
  requester,
  canDecide,
  onClose,
}: {
  op: Op;
  events: Ev[];
  requester: string;
  canDecide: boolean;
  onClose: () => void;
}) {
  const dt = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" }) : "—";
  const fields: [string, ReactNode][] = [
    ["Priority", op.priority],
    ["Status", STATUS_TEXT[op.status] ?? op.status],
    ["Assigned to", op.assigned_to],
    ["Requested by", requester],
    ["Module", ZOE_MODULES[op.module as ZoeModule]?.name ?? op.module],
    ["Created", dt(op.created_at)],
    ["Started", dt(op.started_at)],
    ["Completed", dt(op.completed_at)],
  ];
  return (
    <div className="grid gap-5 rounded-2xl border border-[#38BDF8]/35 bg-[#0D1A3D]/80 p-4 sm:p-5 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className={eyebrow}>Task {op.id.slice(0, 8)}</div>
            <h3 className="mt-1 font-display text-lg font-semibold">{op.title}</h3>
          </div>
          <button
            type="button"
            aria-label="Close task details"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#A9B8DE] hover:bg-white/5 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div>
          <div className={eyebrow}>Description</div>
          <p className="mt-1 text-sm text-[#C3D0F0]">{op.command}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
          {fields.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-[#8FA3D1]">{k}</dt>
              <dd className="capitalize">{v}</dd>
            </div>
          ))}
        </dl>
        {op.tools_used.length > 0 && (
          <p className="text-xs text-[#8FA3D1]">Tools used: {op.tools_used.join(", ")}</p>
        )}
        {op.error && <Banner tone="error">{op.error}</Banner>}
        {op.status === "queued" && op.needs_approval && (
          <ApprovalBox op={op} canDecide={canDecide} />
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className={eyebrow}>Execution history</div>
        <ol className="flex flex-col">
          {events.length === 0 && <li className="text-sm text-[#8FA3D1]">No history recorded.</li>}
          {events.map((e) => (
            <li key={e.id} className="flex gap-3 border-b border-white/5 py-2 text-[13px]">
              <span className="w-16 shrink-0 font-mono text-[11px] text-[#7CC4FF]">
                {new Date(e.created_at).toLocaleTimeString("en-ZA", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: EVENT_COLOR[e.kind] ?? "#8FA3D1" }}
              />
              <span className="min-w-0 break-words text-[#C3D0F0]">{e.text}</span>
            </li>
          ))}
        </ol>
        {op.result && op.status !== "active" && (
          <>
            <div className={cn(eyebrow, "mt-2")}>Result</div>
            <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[#050B1E]/60 p-3 text-[13px] leading-relaxed">
              {op.result}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const EVENT_COLOR: Record<string, string> = {
  created: "#8FA3D1",
  started: "#38BDF8",
  thinking: "#8B6CFF",
  tool: "#38BDF8",
  tool_error: "#FF7A6B",
  held: "#8B6CFF",
  approved: "#34D399",
  rejected: "#FFB347",
  note: "#7CC4FF",
  completed: "#34D399",
  failed: "#FF7A6B",
};

function ActivityFeed({
  events,
  ops,
  agents,
}: {
  events: Ev[];
  ops: Op[];
  agents: { id: number; agent: string; summary: string; level: string; created_at: string }[];
}) {
  const rows = [
    ...events.slice(0, 40).map((e) => ({
      key: `z${e.id}`,
      at: e.created_at,
      who: "Z.O.E",
      text: `${e.text}${ops.find((o) => o.id === e.operation_id) ? ` — ${ops.find((o) => o.id === e.operation_id)!.title}` : ""}`,
      color: EVENT_COLOR[e.kind] ?? "#8FA3D1",
    })),
    ...agents.map((a) => ({
      key: `a${a.id}`,
      at: a.created_at,
      who: a.agent,
      text: a.summary,
      color: a.level === "error" ? "#FF7A6B" : a.level === "warn" ? "#FFB347" : "#7CC4FF",
    })),
  ]
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 30);
  if (!rows.length)
    return <p className="py-6 text-center text-sm text-[#8FA3D1]">No activity recorded yet.</p>;
  return (
    <ol className="flex max-h-[420px] flex-col overflow-y-auto">
      {rows.map((r) => (
        <li key={r.key} className="flex gap-3 border-b border-white/5 py-2 text-[13px]">
          <span className="w-14 shrink-0 font-mono text-[11px] text-[#8FA3D1]">{when(r.at)}</span>
          <span
            className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ background: r.color }}
          />
          <span className="min-w-0 text-[#C3D0F0]">
            <span className="mr-1.5 font-mono text-[10.5px] text-[#7CC4FF]">{r.who}</span>
            {r.text}
          </span>
        </li>
      ))}
    </ol>
  );
}

function InsightTable({
  title,
  rows,
  hitsLabel,
}: {
  title: string;
  rows: (InsightRow & { replied?: number })[];
  hitsLabel: string;
}) {
  return (
    <div className="min-w-0 rounded-xl bg-[#050B1E]/50 p-3">
      <div className="text-[13px] font-semibold">{title}</div>
      {rows.length === 0 ? (
        <p className="mt-1.5 text-xs text-[#7083B3]">Not enough data yet.</p>
      ) : (
        <table className="mt-1.5 w-full text-xs">
          <thead>
            <tr className="text-left text-[#8FA3D1]">
              <th className="py-1 font-medium">Source</th>
              <th className="py-1 text-right font-medium">Total</th>
              <th className="py-1 text-right font-medium">{hitsLabel}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-white/5">
                <td className="py-1 pr-2 text-[#C3D0F0]">{label(r.key)}</td>
                <td className="py-1 text-right font-mono">{r.total}</td>
                <td className="py-1 text-right font-mono">
                  {r.hits} ({r.rate}%)
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const CATEGORIES = [
  "outreach",
  "communication",
  "lead_source",
  "conversion",
  "team",
  "business",
  "preference",
] as const;

function MemoryPanel({
  canApprove,
  insights,
}: {
  canApprove: boolean;
  insights: Awaited<ReturnType<typeof getZoeOverview>>["insights"] | undefined;
}) {
  const qc = useQueryClient();
  const memory = useDb(["zoe-memory"], () =>
    supabase.from("zoe_memory").select("*").order("created_at", { ascending: false }).limit(60),
  );
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("outreach");
  const [content, setContent] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const lessons = (memory.data ?? []) as Lesson[];
  const approved = lessons.filter((l) => l.status === "approved");
  const proposed = lessons.filter((l) => l.status === "proposed");

  async function decide(id: string, decision: "approve" | "reject") {
    const r = await zoeDecideMemory({ data: { id, decision } }).catch((e: Error) => ({
      ok: false,
      message: e.message,
    }));
    setMsg(r.message);
    await qc.invalidateQueries({ queryKey: ["zoe-memory"] });
  }
  async function add(e: FormEvent) {
    e.preventDefault();
    if (content.trim().length < 3) return;
    const r = await zoeAddMemory({ data: { category, content: content.trim() } }).catch(
      (er: Error) => ({
        ok: false,
        message: er.message,
      }),
    );
    setMsg(r.message);
    setContent("");
    await qc.invalidateQueries({ queryKey: ["zoe-memory"] });
  }

  return (
    <div id="memory" className="zoe-glass flex flex-col gap-4 rounded-2xl border-[#8B6CFF]/25 p-4">
      <div>
        <h2 className="font-display text-base font-semibold">Memory &amp; learning</h2>
        <p className="mt-1 text-xs leading-relaxed text-[#A9B8DE]">
          Z.O.E remembers your recent instructions and uses only the lessons a manager or the owner
          has approved. The figures below are recalculated from live data every time this page
          loads; nothing is learned automatically.
        </p>
      </div>

      {insights ? (
        <div className="grid gap-2.5 sm:grid-cols-2">
          <InsightTable
            title="Successful lead sources"
            rows={insights.leadSources}
            hitsLabel="Won"
          />
          <InsightTable
            title="Outreach response by channel"
            rows={insights.channels}
            hitsLabel="Answered"
          />
          <InsightTable
            title="Communication approaches"
            rows={insights.approaches}
            hitsLabel="Answered"
          />
          <InsightTable title="Conversion by industry" rows={insights.conversion} hitsLabel="Won" />
          <div className="min-w-0 rounded-xl bg-[#050B1E]/50 p-3 sm:col-span-2">
            <div className="text-[13px] font-semibold">Team performance</div>
            {insights.team.length === 0 ? (
              <p className="mt-1.5 text-xs text-[#7083B3]">No assigned tasks yet.</p>
            ) : (
              <div className="mt-1.5 flex flex-wrap gap-2">
                {insights.team.map((p) => (
                  <span key={p.name} className="rounded-lg bg-white/5 px-2.5 py-1.5 text-xs">
                    <strong className="font-semibold">{p.name}</strong> · {p.done30d} done in 30
                    days · {p.open} open
                  </span>
                ))}
              </div>
            )}
            <p className="mt-2 text-xs text-[#8FA3D1]">
              Z.O.E: {insights.zoe.completed} completed, {insights.zoe.failed} failed
              {insights.zoe.completed + insights.zoe.failed > 0
                ? ` (${insights.zoe.successRate}% success)`
                : ""}{" "}
              · based on {insights.basis.leads} leads and {insights.basis.messagesSent} sent
              messages
            </p>
          </div>
        </div>
      ) : (
        <p className="text-xs text-[#8FA3D1]">Loading figures…</p>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <div className={eyebrow}>Approved lessons ({approved.length})</div>
          {approved.length === 0 && <p className="text-xs text-[#7083B3]">None yet.</p>}
          {approved.slice(0, 12).map((l) => (
            <div
              key={l.id}
              className="flex items-start justify-between gap-2 rounded-lg bg-[#050B1E]/50 px-3 py-2 text-[13px]"
            >
              <span>
                <span className="mr-1.5 font-mono text-[10.5px] text-[#C9BCFF]">
                  {label(l.category)}
                </span>
                {l.content}
              </span>
              {canApprove && (
                <button
                  type="button"
                  aria-label="Remove lesson"
                  onClick={() => decide(l.id, "reject")}
                  className="shrink-0 rounded p-1 text-[#8FA3D1] hover:text-[#FFB3AA]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <div className={eyebrow}>Waiting for approval ({proposed.length})</div>
          {proposed.length === 0 && <p className="text-xs text-[#7083B3]">Nothing waiting.</p>}
          {proposed.slice(0, 12).map((l) => (
            <div
              key={l.id}
              className="rounded-lg border border-[#8B6CFF]/30 bg-[#8B6CFF]/[.07] px-3 py-2 text-[13px]"
            >
              <span className="mr-1.5 font-mono text-[10.5px] text-[#C9BCFF]">
                {label(l.category)} · {l.proposed_by === "ZOE" ? "from Z.O.E" : "from the team"}
              </span>
              {l.content}
              {canApprove && (
                <div className="mt-1.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => decide(l.id, "approve")}
                    className={cn(btnLine, "min-h-8 px-2.5 text-xs")}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => decide(l.id, "reject")}
                    className="min-h-8 rounded-lg px-2.5 text-xs text-[#A9B8DE] hover:text-white"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="zoe-lesson-cat" className="sr-only">
          Lesson category
        </label>
        <select
          id="zoe-lesson-cat"
          value={category}
          onChange={(e) => setCategory(e.target.value as (typeof CATEGORIES)[number])}
          className="min-h-10 rounded-lg border border-[#7CA0FF]/30 bg-[#050B1E]/70 px-2 text-sm text-slate-100"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {label(c)}
            </option>
          ))}
        </select>
        <label htmlFor="zoe-lesson" className="sr-only">
          Lesson
        </label>
        <input
          id="zoe-lesson"
          value={content}
          maxLength={600}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Teach Z.O.E something about how WisdomCorp works"
          className="min-h-10 min-w-0 flex-1 rounded-lg border border-[#7CA0FF]/30 bg-[#050B1E]/70 px-3 text-sm text-slate-100 placeholder:text-[#7083B3]"
        />
        <button type="submit" className={btnLine} disabled={content.trim().length < 3}>
          {canApprove ? "Save lesson" : "Propose lesson"}
        </button>
      </form>
      {msg && <p className="text-xs text-[#A9B8DE]">{msg}</p>}
    </div>
  );
}
