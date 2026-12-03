import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Send, Sparkles, Trash2 } from "lucide-react";
import {
  askAssistant,
  clearAssistantChat,
  getAssistant,
  nameAssistant,
} from "@/lib/outreach/admin.functions";
import { btn, Card, Field, input, Notice, PageHeader, useMe } from "@/components/admin/kit";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/assistant")({ component: AssistantPage });

const PERSONALITIES = [
  { id: "direct", label: "Direct", text: "Short answers, straight to the point" },
  { id: "friendly", label: "Friendly", text: "Warm and encouraging" },
  { id: "detailed", label: "Detailed", text: "Explains the reasoning and numbers" },
] as const;

const SUGGESTIONS = [
  "What should I do today to hit our profit goal?",
  "Which deals are closest to closing?",
  "Show my tasks",
  "Which market should we focus on: UAE, USA or South Africa?",
];

type Msg = { id: number | string; role: string; content: string; meta?: unknown };

function AssistantPage() {
  const q = useQuery({ queryKey: ["assistant"], queryFn: () => getAssistant() });
  const [renaming, setRenaming] = useState(false);
  const history = useMemo(() => (q.data?.history ?? []) as Msg[], [q.data]);
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error) return <Notice tone="error">{(q.error as Error).message}</Notice>;
  const profile = q.data?.profile;
  if (!profile || renaming)
    return (
      <NameForm
        current={profile ?? null}
        onDone={() => {
          setRenaming(false);
          void q.refetch();
        }}
      />
    );
  return (
    <Chat
      name={profile.name}
      aiReady={!!q.data?.aiReady}
      history={history}
      onRename={() => setRenaming(true)}
    />
  );
}

function NameForm({
  current,
  onDone,
}: {
  current: { name: string; personality: string } | null;
  onDone: () => void;
}) {
  const me = useMe();
  const [name, setName] = useState(current?.name ?? "");
  const [personality, setPersonality] = useState(current?.personality ?? "direct");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await nameAssistant({
        data: { name, personality: personality as "direct" | "friendly" | "detailed" },
      });
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <PageHeader
        title={current ? "Rename your AI" : "Meet your personal AI"}
        subtitle="Your own assistant. It sees the same leads and goals as you, does your admin, and suggests what to do next. Only you can see your chat."
      />
      <Card>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Give it a name" hint="Anything you like: Nova, Sage, Max…">
            <input
              className={input}
              value={name}
              maxLength={40}
              autoFocus
              required
              placeholder="e.g. Nova"
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <div>
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              How should it talk to {me.displayName ?? "you"}?
            </span>
            <div className="grid gap-2 sm:grid-cols-3">
              {PERSONALITIES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPersonality(p.id)}
                  className={cn(
                    "rounded-xl border p-3 text-left text-sm transition",
                    personality === p.id
                      ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                      : "border-border hover:border-primary/50",
                  )}
                >
                  <div className="font-semibold">{p.label}</div>
                  <div className="text-xs text-muted-foreground">{p.text}</div>
                </button>
              ))}
            </div>
          </div>
          {err && <Notice tone="error">{err}</Notice>}
          <button className={cn(btn.primary, "w-full")} disabled={busy || !name.trim()}>
            <Sparkles className="h-4 w-4" /> {current ? "Save" : `Create ${name.trim() || "my AI"}`}
          </button>
        </form>
      </Card>
    </div>
  );
}

/** Minimal formatting for replies: **bold** and bullet lines. Text only, no HTML injection. */
function Rich({ text }: { text: string }) {
  return (
    <div className="space-y-1">
      {text.split("\n").map((line, i) => {
        const bullet = /^\s*([-•*]|\d+\.)\s+/.exec(line);
        const body = bullet ? line.slice(bullet[0].length) : line;
        const parts = body
          .split(/(\*\*[^*]+\*\*)/g)
          .map((p, j) =>
            p.startsWith("**") && p.endsWith("**") ? <strong key={j}>{p.slice(2, -2)}</strong> : p,
          );
        if (!line.trim()) return <div key={i} className="h-1" />;
        return bullet ? (
          <div key={i} className="flex gap-2">
            <span className="text-muted-foreground">
              {/^\d/.test(bullet[1]!) ? bullet[1] : "•"}
            </span>
            <span>{parts}</span>
          </div>
        ) : (
          <p key={i}>{parts}</p>
        );
      })}
    </div>
  );
}

function Chat({
  name,
  aiReady,
  history,
  onRename,
}: {
  name: string;
  aiReady: boolean;
  history: Msg[];
  onRename: () => void;
}) {
  const qc = useQueryClient();
  const [msgs, setMsgs] = useState<Msg[]>(history);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setMsgs(history);
  }, [history]);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [msgs, busy]);

  async function send(t: string) {
    const clean = t.trim();
    if (!clean || busy) return;
    setText("");
    setBusy(true);
    setMsgs((m) => [...m, { id: `u${Date.now()}`, role: "user", content: clean }]);
    const r = await askAssistant({ data: { text: clean } }).catch((e: Error) => ({
      ok: false as const,
      reply: e.message,
      tools: [] as string[],
    }));
    setMsgs((m) => [
      ...m,
      { id: `a${Date.now()}`, role: r.ok ? "assistant" : "error", content: r.reply },
    ]);
    setBusy(false);
    if (r.ok && r.tools.length) await qc.invalidateQueries();
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-7rem)] max-w-3xl flex-col lg:h-[calc(100vh-4rem)]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-semibold leading-tight">{name}</h1>
            <p className="text-xs text-muted-foreground">
              Your personal AI · only you see this chat
            </p>
          </div>
        </div>
        <div className="flex gap-1">
          <button className={btn.ghost} onClick={onRename}>
            Rename
          </button>
          <button
            className={btn.ghost}
            aria-label="Clear chat"
            onClick={async () => {
              await clearAssistantChat();
              setMsgs([]);
            }}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
      {!aiReady && (
        <div className="mb-3">
          <Notice tone="warn">
            {name} needs the Claude API key to think for itself. Until the owner adds
            ANTHROPIC_API_KEY in the app's secrets, {name} can only show your goal plan and tasks.
          </Notice>
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto rounded-2xl border border-border bg-card p-3 sm:p-4">
        {msgs.length === 0 && (
          <div className="py-6 text-center">
            <p className="text-sm text-muted-foreground">
              Hi, I'm {name}. Ask me anything about your leads, goals and tasks.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} className={btn.outline} onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m) => (
          <div
            key={m.id}
            className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}
          >
            <div
              className={cn(
                "max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm",
                m.role === "user"
                  ? "rounded-br-md bg-primary text-primary-foreground"
                  : m.role === "error"
                    ? "border border-destructive/30 bg-destructive/10 text-destructive"
                    : "rounded-bl-md bg-muted text-foreground",
              )}
            >
              {m.role === "user" ? (
                <p className="whitespace-pre-wrap">{m.content}</p>
              ) : (
                <Rich text={m.content} />
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-md bg-muted px-3.5 py-2.5 text-sm text-muted-foreground">
              {name} is thinking…
            </div>
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <input
          className={input}
          value={text}
          maxLength={4000}
          placeholder={`Ask ${name}…`}
          onChange={(e) => setText(e.target.value)}
        />
        <button className={btn.primary} disabled={busy || !text.trim()} aria-label="Send">
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
