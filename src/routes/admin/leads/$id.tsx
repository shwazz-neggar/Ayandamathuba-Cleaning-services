import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { runAgent, sendManualMessage } from "@/lib/outreach/admin.functions";
import { CHANNELS, STAGES, STAGE_LABELS, type Lead } from "@/lib/outreach/types";
import {
  Badge,
  btn,
  Card,
  Empty,
  Field,
  input,
  Notice,
  PageHeader,
  cash,
  StageBadge,
  useAction,
  useDb,
  when,
} from "@/components/admin/kit";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/leads/$id")({ component: LeadPage });

type Editable = Pick<
  Lead,
  | "business_name"
  | "contact_name"
  | "industry"
  | "country"
  | "city"
  | "address"
  | "phone"
  | "email"
  | "whatsapp"
  | "website_url"
  | "website_status"
  | "instagram_url"
  | "facebook_url"
  | "stage"
  | "lead_score"
  | "size_estimate"
  | "recommended_service"
  | "recommended_price"
  | "min_price"
  | "estimated_value"
  | "actual_value"
  | "lost_reason"
  | "next_followup_at"
  | "contact_consent"
  | "needs_human"
  | "notes"
  | "research_notes"
  | "assigned_agent"
>;

const TEXT_FIELDS: [keyof Editable, string, string?][] = [
  ["business_name", "Business name"],
  ["contact_name", "Contact person"],
  ["industry", "Industry"],
  ["city", "City"],
  ["country", "Country (ZA, AE or US)"],
  ["address", "Address"],
  ["email", "Email", "email"],
  ["phone", "Phone"],
  ["whatsapp", "WhatsApp number"],
  ["website_url", "Website"],
  ["facebook_url", "Facebook"],
  ["instagram_url", "Instagram"],
  ["recommended_service", "Recommended service"],
  ["size_estimate", "Size (estimate)"],
  ["lost_reason", "Lost reason"],
];
const NUM_FIELDS: [keyof Editable, string][] = [
  ["lead_score", "Lead score (1–100)"],
  ["recommended_price", "Recommended price (R)"],
  ["min_price", "Minimum price (R)"],
  ["estimated_value", "Estimated deal value (in the client's currency)"],
  ["actual_value", "Actual deal value (R)"],
];

function LeadPage() {
  const { id } = Route.useParams();
  const lead = useDb(["lead", id], () => supabase.from("leads").select("*").eq("id", id).single());
  const msgs = useDb(
    ["lead-msgs", id],
    () =>
      supabase
        .from("messages")
        .select(
          "id,direction,channel,subject,body,status,agent,kind,intent,error,created_at,sent_at",
        )
        .eq("lead_id", id)
        .order("created_at", { ascending: true }),
    { refetchInterval: 15_000 },
  );
  const activity = useDb(["lead-activity", id], () =>
    supabase
      .from("agent_activity")
      .select("id,agent,summary,level,created_at")
      .eq("lead_id", id)
      .order("created_at", { ascending: false })
      .limit(30),
  );
  const quotes = useDb(["lead-quotes", id], () =>
    supabase
      .from("quotes")
      .select("id,number,total,currency,status,created_at")
      .eq("lead_id", id)
      .order("created_at", { ascending: false }),
  );
  const { run, busy, view } = useAction();
  const l = lead.data;
  if (lead.error) return <Notice tone="error">{(lead.error as Error).message}</Notice>;
  if (!l) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const agent = (action: "research" | "price" | "first_touch" | "quote", label: string) => (
    <button
      className={btn.outline}
      disabled={!!busy || l.opted_out}
      onClick={() => run(action, () => runAgent({ data: { action, leadId: id } }))}
    >
      {busy === action ? "Working…" : label}
    </button>
  );

  return (
    <div className="space-y-4">
      <Link to="/admin/leads" className={btn.ghost}>
        <ArrowLeft className="h-4 w-4" /> All leads
      </Link>
      <PageHeader
        title={l.business_name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StageBadge stage={l.stage} />
            {l.lead_score != null && <Badge tone="blue">Score {l.lead_score}</Badge>}
            {l.needs_human && <Badge tone="amber">Needs you</Badge>}
            {l.opted_out && <Badge tone="red">Opted out — no contact</Badge>}
            <span className="text-xs">
              Source: {l.source} · consent: {l.contact_consent} · assigned to {l.assigned_agent}
            </span>
          </span>
        }
        actions={
          <>
            {agent("research", "Research (ZOE)")}
            {agent("price", "Price (JONES)")}
            {agent("first_touch", "Draft first message (AXL)")}
            {agent("quote", "Draft quote (JONES)")}
          </>
        }
      />
      {view}
      <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
        <div className="space-y-4">
          <Card title="Conversation">
            {!msgs.data?.length ? (
              <Empty>No messages yet.</Empty>
            ) : (
              <ul className="space-y-3">
                {msgs.data.map((m) => (
                  <li
                    key={m.id}
                    className={cn(
                      "max-w-[90%] rounded-2xl px-3 py-2 text-sm",
                      m.direction === "inbound" ? "bg-muted" : "ml-auto bg-primary/10",
                    )}
                  >
                    <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">
                        {m.direction === "inbound"
                          ? (l.contact_name ?? l.business_name)
                          : (m.agent ?? "WisdomCorp")}
                      </span>
                      <span>{m.channel}</span>
                      <span>· {when(m.sent_at ?? m.created_at)}</span>
                      {m.direction === "outbound" && (
                        <Badge
                          tone={
                            m.status === "sent" || m.status === "delivered" || m.status === "read"
                              ? "green"
                              : m.status === "failed" || m.status === "rejected"
                                ? "red"
                                : "amber"
                          }
                        >
                          {m.status.replace("_", " ")}
                        </Badge>
                      )}
                      {m.intent && <Badge>{m.intent.replace(/_/g, " ")}</Badge>}
                    </div>
                    {m.subject && <div className="font-semibold">{m.subject}</div>}
                    <div className="whitespace-pre-wrap break-words">{m.body}</div>
                    {m.error && <div className="mt-1 text-xs text-destructive">{m.error}</div>}
                  </li>
                ))}
              </ul>
            )}
            {!l.opted_out && <Composer lead={l} onSent={() => msgs.refetch()} />}
          </Card>
          <EditLead lead={l} />
        </div>
        <div className="space-y-4">
          <Card title="Pricing (JONES)">
            {l.recommended_price == null ? (
              <Empty>Not priced yet.</Empty>
            ) : (
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <dt className="text-muted-foreground">Recommended</dt>
                <dd className="text-right font-semibold">
                  {cash(l.recommended_price, l.currency)}
                </dd>
                <dt className="text-muted-foreground">Minimum</dt>
                <dd className="text-right">{cash(l.min_price, l.currency)}</dd>
                <dt className="text-muted-foreground">Estimated cost</dt>
                <dd className="text-right">{cash(l.estimated_cost, l.currency)}</dd>
                <dt className="text-muted-foreground">Expected profit</dt>
                <dd className="text-right">{cash(l.expected_profit, l.currency)}</dd>
                <dt className="text-muted-foreground">Confidence</dt>
                <dd className="text-right">{l.price_confidence ?? "—"}%</dd>
                <dd className="col-span-2 text-xs text-muted-foreground">{l.price_reason}</dd>
              </dl>
            )}
            {!!quotes.data?.length && (
              <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
                {quotes.data.map((q) => (
                  <li key={q.id} className="flex justify-between">
                    <Link to="/admin/finance" className="hover:underline">
                      {q.number}
                    </Link>
                    <span>
                      {cash(q.total, q.currency)} · {q.status.replace("_", " ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Research (ZOE)">
            {l.research_notes ? (
              <pre className="whitespace-pre-wrap break-words font-sans text-sm text-foreground">
                {l.research_notes}
              </pre>
            ) : (
              <Empty>Not researched yet.</Empty>
            )}
          </Card>
          <Card title="History">
            <ul className="space-y-2 text-sm">
              {(activity.data ?? []).map((a) => (
                <li key={a.id} className="flex gap-2">
                  <Badge>{a.agent}</Badge>
                  <span className={cn("flex-1", a.level === "error" && "text-destructive")}>
                    {a.summary}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {when(a.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Composer({ lead, onSent }: { lead: Lead; onSent: () => void }) {
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>(
    lead.email ? "email" : "whatsapp",
  );
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const { run, busy, view } = useAction();
  return (
    <div className="mt-4 space-y-2 border-t border-border pt-4">
      <div className="flex flex-wrap gap-2">
        <select
          className={cn(input, "w-auto")}
          value={channel}
          onChange={(e) => setChannel(e.target.value as typeof channel)}
        >
          {CHANNELS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {channel === "email" && (
          <input
            className={cn(input, "flex-1")}
            placeholder="Subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        )}
      </div>
      <textarea
        className={cn(input, "min-h-24")}
        placeholder="Write a message yourself — it is sent immediately (opt-outs and platform rules still apply)."
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <button
        className={btn.primary}
        disabled={!body.trim() || !!busy}
        onClick={async () => {
          const r = await run("send", () =>
            sendManualMessage({
              data: { leadId: lead.id, channel, body, ...(subject ? { subject } : {}) },
            }),
          );
          if (r === "Sent") setBody("");
          onSent();
        }}
      >
        {busy ? "Sending…" : "Send"}
      </button>
      {view}
    </div>
  );
}

function EditLead({ lead }: { lead: Lead }) {
  const [f, setF] = useState<Partial<Editable>>({});
  const { run, busy, view } = useAction();
  useEffect(() => setF({}), [lead.id]);
  const val = <K extends keyof Editable>(k: K) => (k in f ? f[k] : lead[k]) as Editable[K];
  const set = <K extends keyof Editable>(k: K, v: Editable[K]) => setF((p) => ({ ...p, [k]: v }));
  const dirty = Object.keys(f).length > 0;
  return (
    <Card title="Lead details" action={dirty && <Badge tone="amber">Unsaved</Badge>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Stage">
          <select
            className={input}
            value={val("stage")}
            onChange={(e) => set("stage", e.target.value)}
          >
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Website status">
          <select
            className={input}
            value={val("website_status")}
            onChange={(e) => set("website_status", e.target.value)}
          >
            {["none", "outdated", "basic", "good", "unknown"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <Field label="Contact consent" hint="Set to granted only if they agreed to hear from you.">
          <select
            className={input}
            value={val("contact_consent")}
            onChange={(e) => set("contact_consent", e.target.value)}
          >
            {["unknown", "requested", "granted", "refused"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <Field label="Assigned to">
          <select
            className={input}
            value={val("assigned_agent")}
            onChange={(e) => set("assigned_agent", e.target.value)}
          >
            {["DOOM", "ZOE", "AXL", "JJ", "JONES", "HUMAN"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        {TEXT_FIELDS.map(([k, l, type]) => (
          <Field key={k} label={l}>
            <input
              className={input}
              type={type ?? "text"}
              value={(val(k) as string | null) ?? ""}
              onChange={(e) => set(k, (e.target.value || null) as never)}
            />
          </Field>
        ))}
        {NUM_FIELDS.map(([k, l]) => (
          <Field key={k} label={l}>
            <input
              className={input}
              type="number"
              min={0}
              value={(val(k) as number | null) ?? ""}
              onChange={(e) =>
                set(k, (e.target.value === "" ? null : Number(e.target.value)) as never)
              }
            />
          </Field>
        ))}
        <Field label="Next follow-up">
          <input
            className={input}
            type="datetime-local"
            value={
              val("next_followup_at")
                ? new Date(val("next_followup_at")!).toISOString().slice(0, 16)
                : ""
            }
            onChange={(e) =>
              set(
                "next_followup_at",
                e.target.value ? new Date(e.target.value).toISOString() : null,
              )
            }
          />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input
            type="checkbox"
            checked={val("needs_human")}
            onChange={(e) => set("needs_human", e.target.checked)}
          />{" "}
          Needs my attention
        </label>
        <Field label="Notes">
          <textarea
            className={cn(input, "min-h-24 sm:col-span-2")}
            value={val("notes") ?? ""}
            onChange={(e) => set("notes", e.target.value || null)}
          />
        </Field>
        <Field label="Research notes">
          <textarea
            className={cn(input, "min-h-24")}
            value={val("research_notes") ?? ""}
            onChange={(e) => set("research_notes", e.target.value || null)}
          />
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          className={btn.primary}
          disabled={!dirty || !!busy}
          onClick={() =>
            run("save", async () => {
              const r = await supabase.from("leads").update(f).eq("id", lead.id);
              if (r.error) throw new Error(r.error.message);
              setF({});
              return "Saved";
            })
          }
        >
          Save changes
        </button>
        {dirty && (
          <button className={btn.outline} onClick={() => setF({})}>
            Discard
          </button>
        )}
        <button
          className={btn.danger}
          disabled={!!busy}
          onClick={() => {
            if (window.confirm(`Delete ${lead.business_name} and its conversations permanently?`))
              void run("delete", async () => {
                const r = await supabase.from("leads").delete().eq("id", lead.id);
                if (r.error) throw new Error(r.error.message);
                window.location.href = "/admin/leads";
                return "Deleted";
              });
          }}
        >
          Delete lead
        </button>
      </div>
      {view && <div className="mt-3">{view}</div>}
      <p className="mt-3 text-xs text-muted-foreground">
        Opt-outs can’t be undone here: once someone asks not to be contacted they stay on the
        do-not-contact list.
      </p>
    </Card>
  );
}
