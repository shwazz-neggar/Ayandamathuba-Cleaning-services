import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState, type FormEvent } from "react";
import { LayoutGrid, List, Plus, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { runAgent } from "@/lib/outreach/admin.functions";
import { leadDedupeKey, normalizeEmail } from "@/lib/outreach/normalize";
import { STAGES, STAGE_LABELS } from "@/lib/outreach/types";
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
  cashTotals,
  StageBadge,
  useAction,
  useDb,
  when,
} from "@/components/admin/kit";
import { cn } from "@/lib/utils";
import { currencyFor } from "@/lib/outreach/markets";

export const Route = createFileRoute("/admin/leads/")({ component: Leads });

const COLS =
  "id,business_name,industry,city,stage,lead_score,email,phone,website_status,recommended_price,estimated_value,needs_human,opted_out,last_contacted_at,next_followup_at,updated_at,source,currency";

function Leads() {
  const [view, setView] = useState<"list" | "board">("list");
  const [q, setQ] = useState("");
  const [stage, setStage] = useState<string>("all");
  const [adding, setAdding] = useState(false);
  const leads = useDb(
    ["leads"],
    () => supabase.from("leads").select(COLS).order("updated_at", { ascending: false }).limit(500),
    { refetchInterval: 30_000 },
  );
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (leads.data ?? []).filter(
      (l) =>
        (stage === "all" || l.stage === stage || (stage === "attention" && l.needs_human)) &&
        (!t ||
          [l.business_name, l.industry, l.city, l.email].some((v) => v?.toLowerCase().includes(t))),
    );
  }, [leads.data, q, stage]);
  const { run, busy, view: result } = useAction();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Leads & CRM"
        subtitle={`${leads.data?.length ?? 0} leads · every field is editable on the lead page`}
        actions={
          <>
            <button
              className={btn.outline}
              disabled={!!busy}
              onClick={() => run("discover", () => runAgent({ data: { action: "discover" } }))}
            >
              {busy === "discover" ? "ZOE is searching…" : "Find new leads (ZOE)"}
            </button>
            <button className={btn.primary} onClick={() => setAdding(!adding)}>
              <Plus className="h-4 w-4" /> Add lead
            </button>
          </>
        }
      />
      {result}
      {adding && <AddLead onDone={() => setAdding(false)} />}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            className={cn(input, "pl-9")}
            placeholder="Search name, industry, city, email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select
          className={cn(input, "w-auto")}
          value={stage}
          onChange={(e) => setStage(e.target.value)}
        >
          <option value="all">All stages</option>
          <option value="attention">Needs you</option>
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABELS[s]}
            </option>
          ))}
        </select>
        <div className="flex rounded-full border border-border p-0.5">
          <button
            aria-label="List"
            className={cn(
              "rounded-full p-1.5",
              view === "list" && "bg-primary text-primary-foreground",
            )}
            onClick={() => setView("list")}
          >
            <List className="h-4 w-4" />
          </button>
          <button
            aria-label="Pipeline"
            className={cn(
              "rounded-full p-1.5",
              view === "board" && "bg-primary text-primary-foreground",
            )}
            onClick={() => setView("board")}
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
        </div>
      </div>
      {leads.error && <Notice tone="error">{(leads.error as Error).message}</Notice>}
      {!rows.length ? (
        <Empty>
          {leads.isLoading
            ? "Loading…"
            : "No leads match. Add one, convert a website enquiry, or let ZOE search (needs a Google Places key)."}
        </Empty>
      ) : view === "list" ? (
        <LeadList rows={rows} />
      ) : (
        <Board rows={rows} />
      )}
    </div>
  );
}

type Row = {
  id: string;
  business_name: string;
  industry: string | null;
  city: string | null;
  stage: string;
  lead_score: number | null;
  email: string | null;
  phone: string | null;
  recommended_price: number | null;
  estimated_value: number | null;
  currency: string;
  needs_human: boolean;
  opted_out: boolean;
  last_contacted_at: string | null;
  next_followup_at: string | null;
  updated_at: string;
};

function LeadList({ rows }: { rows: Row[] }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <ul className="divide-y divide-border">
        {rows.map((l) => (
          <li key={l.id}>
            <Link
              to="/admin/leads/$id"
              params={{ id: l.id }}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/60"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{l.business_name}</span>
                  {l.needs_human && <Badge tone="amber">Needs you</Badge>}
                  {l.opted_out && <Badge tone="red">Opted out</Badge>}
                </div>
                <div className="text-xs text-muted-foreground">
                  {[l.industry, l.city, l.email ?? l.phone].filter(Boolean).join(" · ") || "—"}
                </div>
              </div>
              <StageBadge stage={l.stage} />
              <span className="w-14 text-right text-sm font-semibold" title="Lead score">
                {l.lead_score ?? "—"}
              </span>
              <span className="hidden w-24 text-right text-sm sm:block">
                {cash(l.estimated_value ?? l.recommended_price, l.currency)}
              </span>
              <span className="hidden w-20 text-right text-xs text-muted-foreground md:block">
                {when(l.updated_at)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Board({ rows }: { rows: Row[] }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2">
      <div className="flex gap-3">
        {STAGES.map((s) => {
          const items = rows.filter((r) => r.stage === s);
          const valued = items.filter((r) => Number(r.estimated_value ?? 0) > 0);
          return (
            <div key={s} className="w-64 shrink-0 rounded-2xl bg-muted/60 p-2">
              <div className="mb-2 flex items-center justify-between px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <span>
                  {STAGE_LABELS[s]} · {items.length}
                </span>
                {valued.length > 0 && (
                  <span>
                    {cashTotals(
                      valued,
                      (r) => Number(r.estimated_value),
                      (r) => r.currency,
                    )}
                  </span>
                )}
              </div>
              <div className="space-y-2">
                {items.map((l) => (
                  <Link
                    key={l.id}
                    to="/admin/leads/$id"
                    params={{ id: l.id }}
                    className="block rounded-xl border border-border bg-card p-3 text-sm hover:border-primary"
                  >
                    <div className="font-semibold">{l.business_name}</div>
                    <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                      <span>{l.city ?? "—"}</span>
                      <span>Score {l.lead_score ?? "—"}</span>
                    </div>
                    {l.needs_human && (
                      <div className="mt-1">
                        <Badge tone="amber">Needs you</Badge>
                      </div>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AddLead({ onDone }: { onDone: () => void }) {
  const nav = useNavigate();
  const [f, setF] = useState({
    business_name: "",
    contact_name: "",
    email: "",
    phone: "",
    city: "",
    industry: "",
    website_url: "",
    country: "ZA",
  });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({ ...f, [k]: e.target.value });
  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const clean = Object.fromEntries(
      Object.entries(f).map(([k, v]) => [k, v.trim() || null]),
    ) as Record<keyof typeof f, string | null>;
    const r = await supabase
      .from("leads")
      .insert({
        ...clean,
        business_name: f.business_name.trim(),
        email: normalizeEmail(clean.email),
        source: "manual",
        currency: currencyFor(f.country, "ZAR"),
        dedupe_key: leadDedupeKey({
          business_name: f.business_name,
          city: clean.city,
          phone: clean.phone,
          email: clean.email,
          country: clean.country,
        }),
      })
      .select("id")
      .single();
    if (r.error)
      return setErr(
        /duplicate|unique/i.test(r.error.message)
          ? "This business is already in your CRM."
          : r.error.message,
      );
    onDone();
    await nav({ to: "/admin/leads/$id", params: { id: r.data.id } });
  }
  return (
    <Card title="Add a lead manually">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Business name *">
          <input
            className={input}
            required
            value={f.business_name}
            onChange={set("business_name")}
          />
        </Field>
        <Field label="Contact person">
          <input className={input} value={f.contact_name} onChange={set("contact_name")} />
        </Field>
        <Field label="Email">
          <input className={input} type="email" value={f.email} onChange={set("email")} />
        </Field>
        <Field label="Phone / WhatsApp">
          <input className={input} value={f.phone} onChange={set("phone")} />
        </Field>
        <Field label="City">
          <input className={input} value={f.city} onChange={set("city")} />
        </Field>
        <Field label="Industry">
          <input className={input} value={f.industry} onChange={set("industry")} />
        </Field>
        <Field label="Website">
          <input
            className={input}
            value={f.website_url}
            onChange={set("website_url")}
            placeholder="https://"
          />
        </Field>
        <Field label="Country" hint="Prices and messages follow this country">
          <select
            className={input}
            value={f.country}
            onChange={(e) => setF({ ...f, country: e.target.value })}
          >
            <option value="ZA">South Africa (rand)</option>
            <option value="AE">United Arab Emirates (dirham)</option>
            <option value="US">United States (dollar)</option>
          </select>
        </Field>
        {err && (
          <div className="sm:col-span-2">
            <Notice tone="error">{err}</Notice>
          </div>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <button className={btn.primary}>Save lead</button>
          <button type="button" className={btn.outline} onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </Card>
  );
}
