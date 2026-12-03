import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, CircleDashed } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getIntegrations, testIntegration } from "@/lib/outreach/admin.functions";
import { CHANNELS, MODE_INFO, MODES, type PricingRule, type Settings } from "@/lib/outreach/types";
import { SERVICES } from "@/lib/content";
import {
  Badge,
  btn,
  Card,
  Field,
  input,
  Notice,
  PageHeader,
  useAction,
  useDb,
  when,
} from "@/components/admin/kit";
import { cn } from "@/lib/utils";
import { MARKETS, parseFx } from "@/lib/outreach/markets";
import { GmailCard } from "@/components/admin/gmail-card";

export const Route = createFileRoute("/admin/settings")({ component: SettingsPage });

const AI_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 — best judgement (default)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — balanced cost" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — lowest cost" },
];
const MARKET_CODES = ["ZA", "AE", "US"] as const;
const list = (v: string[]) => v.join(", ");
const parseList = (v: string) =>
  v
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

function SettingsPage() {
  const s = useDb(["settings"], () =>
    supabase.from("outreach_settings").select("*").eq("id", 1).single(),
  );
  return (
    <div className="space-y-5">
      <PageHeader
        title="Outreach Command Centre"
        subtitle="Targets, limits, channels, pricing and integrations. Approval rules for discounts beyond your limit, contracts, refunds and disputes apply in every mode."
      />
      {s.data ? (
        <SettingsForm initial={s.data} />
      ) : (
        <p className="text-sm text-muted-foreground">Loading…</p>
      )}
      <GmailCard />
      <PricingRules />
      <MarketPrices />
      <Integrations />
    </div>
  );
}

function SettingsForm({ initial }: { initial: Settings }) {
  const [f, setF] = useState<Settings>(initial);
  const [lists, setLists] = useState({
    target_countries: list(initial.target_countries),
    target_cities: list(initial.target_cities),
    industries: list(initial.industries),
  });
  useEffect(() => setF(initial), [initial]);
  const { run, busy, view } = useAction();
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setF((p) => ({ ...p, [k]: v }));
  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set(k, Number(e.target.value) as never);
  const txt =
    (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      set(k, (e.target.value || null) as never);
  const toggleIn = (k: "preferred_channels" | "services_to_promote", v: string) =>
    set(k, f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v]);
  async function save() {
    const { updated_at: _u, id: _id, ...rest } = f;
    const patch = {
      ...rest,
      target_countries: parseList(lists.target_countries).map((c) => c.toUpperCase()),
      target_cities: parseList(lists.target_cities),
      industries: parseList(lists.industries),
    };
    const r = await supabase.from("outreach_settings").update(patch).eq("id", 1);
    if (r.error) throw new Error(r.error.message);
    return "Settings saved";
  }
  return (
    <>
      <Card title="Operating mode">
        <div className="grid gap-3 md:grid-cols-3">
          {MODES.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => set("operating_mode", m)}
              className={cn(
                "rounded-xl border p-3 text-left transition",
                f.operating_mode === m
                  ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                  : "border-border hover:border-primary/50",
              )}
            >
              <div className="font-semibold">{MODE_INFO[m].label}</div>
              <p className="mt-1 text-xs text-muted-foreground">{MODE_INFO[m].text}</p>
            </button>
          ))}
        </div>
        <label className="mt-4 flex items-center gap-3 text-sm font-semibold">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={f.agents_active}
            onChange={(e) => set("agents_active", e.target.checked)}
          />
          Agents switched on{" "}
          {f.agents_active ? <Badge tone="green">On</Badge> : <Badge tone="red">Paused</Badge>}
        </label>
        {f.operating_mode === "autonomous" && (
          <div className="mt-3">
            <Notice tone="warn">
              Autonomous: routine messages within your rules are sent without asking. High-value
              deals, out-of-limit discounts, contracts, refunds, disputes and anything unusual still
              wait for you.
            </Notice>
          </div>
        )}
      </Card>
      <Card title="Targeting">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Countries
            </span>
            <div className="flex flex-wrap gap-2">
              {MARKET_CODES.map((c) => {
                const on = parseList(lists.target_countries)
                  .map((x) => x.toUpperCase())
                  .includes(c);
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      const cur = parseList(lists.target_countries).map((x) => x.toUpperCase());
                      const next = on ? cur.filter((x) => x !== c) : [...cur, c];
                      setLists({ ...lists, target_countries: list(next) });
                    }}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-sm font-semibold transition",
                      on ? "border-primary bg-primary text-primary-foreground" : "border-border",
                    )}
                  >
                    {MARKETS[c]!.label}
                  </button>
                );
              })}
            </div>
            <span className="mt-1 block text-xs text-muted-foreground">
              UAE uses consent-first rules (one polite approach, no unanswered follow-ups). US
              emails get your business address added (CAN-SPAM).
            </span>
          </div>
          <Field label="Cities" hint="Comma separated">
            <input
              className={input}
              value={lists.target_cities}
              onChange={(e) => setLists({ ...lists, target_cities: e.target.value })}
              placeholder="Johannesburg, Pretoria, Cape Town"
            />
          </Field>
          <Field
            label="Industries"
            hint="Used as Google search terms, e.g. plumbers, hair salons, dentists"
          >
            <input
              className={input}
              value={lists.industries}
              onChange={(e) => setLists({ ...lists, industries: e.target.value })}
            />
          </Field>
          <Field label="Minimum lead score to contact">
            <input
              className={input}
              type="number"
              min={1}
              max={100}
              value={f.min_lead_score}
              onChange={num("min_lead_score")}
            />
          </Field>
        </div>
        <div className="mt-3">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Services to promote
          </span>
          <div className="flex flex-wrap gap-2">
            {SERVICES.map((sv) => (
              <label
                key={sv.slug}
                className={cn(
                  "cursor-pointer rounded-full border px-3 py-1 text-sm",
                  f.services_to_promote.includes(sv.slug)
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border",
                )}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={f.services_to_promote.includes(sv.slug)}
                  onChange={() => toggleIn("services_to_promote", sv.slug)}
                />
                {sv.title}
              </label>
            ))}
          </div>
        </div>
      </Card>
      <Card title="Volume, channels & follow-ups">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Daily lead target">
            <input
              className={input}
              type="number"
              min={0}
              max={500}
              value={f.daily_lead_target}
              onChange={num("daily_lead_target")}
            />
          </Field>
          <Field label="Daily outreach limit">
            <input
              className={input}
              type="number"
              min={0}
              max={200}
              value={f.daily_outreach_limit}
              onChange={num("daily_outreach_limit")}
            />
          </Field>
          <Field label="Follow-up interval (days)">
            <input
              className={input}
              type="number"
              min={1}
              max={60}
              value={f.followup_interval_days}
              onChange={num("followup_interval_days")}
            />
          </Field>
          <Field label="Max follow-ups" hint="Consent-first countries: 0 unless they reply">
            <input
              className={input}
              type="number"
              min={0}
              max={5}
              value={f.max_followups}
              onChange={num("max_followups")}
            />
          </Field>
          <Field label="Quiet hours start (0–23)">
            <input
              className={input}
              type="number"
              min={0}
              max={23}
              value={f.quiet_hours_start}
              onChange={num("quiet_hours_start")}
            />
          </Field>
          <Field label="Quiet hours end (0–23)">
            <input
              className={input}
              type="number"
              min={0}
              max={23}
              value={f.quiet_hours_end}
              onChange={num("quiet_hours_end")}
            />
          </Field>
          <Field label="Time zone">
            <input
              className={input}
              value={f.timezone}
              onChange={(e) => set("timezone", e.target.value)}
            />
          </Field>
        </div>
        <div className="mt-3">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Preferred channels (in order of preference)
          </span>
          <div className="flex flex-wrap gap-2">
            {CHANNELS.map((c) => (
              <label
                key={c}
                className={cn(
                  "cursor-pointer rounded-full border px-3 py-1 text-sm",
                  f.preferred_channels.includes(c)
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border",
                )}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={f.preferred_channels.includes(c)}
                  onChange={() => toggleIn("preferred_channels", c)}
                />
                {c}
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Cold outreach is effectively email-only: WhatsApp needs prior opt-in, and
            Messenger/Instagram only allow replies.
          </p>
        </div>
      </Card>
      <Card title="Pricing & negotiation limits">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Max discount without approval (%)">
            <input
              className={input}
              type="number"
              min={0}
              max={50}
              value={f.max_discount_pct}
              onChange={num("max_discount_pct")}
            />
          </Field>
          <Field label="High-value deal threshold (R)" hint="Deals at or above need your approval">
            <input
              className={input}
              type="number"
              min={0}
              value={f.high_value_threshold}
              onChange={num("high_value_threshold")}
            />
          </Field>
          <Field label="Minimum margin (%)">
            <input
              className={input}
              type="number"
              min={0}
              max={90}
              value={f.min_margin_pct}
              onChange={num("min_margin_pct")}
            />
          </Field>
          <Field label="Your hourly cost (R)" hint="Used to estimate cost and profit">
            <input
              className={input}
              type="number"
              min={0}
              value={f.hourly_cost}
              onChange={num("hourly_cost")}
            />
          </Field>
          {(["USD", "AED"] as const).map((cur) => (
            <Field key={cur} label={`Rand per 1 ${cur}`} hint="Exchange rate for totals and costs">
              <input
                className={input}
                type="number"
                min={0.01}
                step="0.01"
                value={parseFx(f.fx_rates)[cur] ?? ""}
                onChange={(e) =>
                  set("fx_rates", { ...parseFx(f.fx_rates), ZAR: 1, [cur]: Number(e.target.value) })
                }
              />
            </Field>
          ))}
        </div>
      </Card>
      <Card title="Identity & AI">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Sender name" hint="Signs outreach messages">
            <input
              className={input}
              value={f.sender_name}
              onChange={(e) => set("sender_name", e.target.value)}
            />
          </Field>
          <Field label="Owner email for alerts">
            <input
              className={input}
              type="email"
              value={f.owner_email ?? ""}
              onChange={txt("owner_email")}
            />
          </Field>
          <Field label="Website URL">
            <input
              className={input}
              value={f.website_url ?? ""}
              onChange={txt("website_url")}
              placeholder="https://"
            />
          </Field>
          <Field label="AI model">
            <select
              className={input}
              value={f.ai_model}
              onChange={(e) => set("ai_model", e.target.value)}
            >
              {AI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Business address"
            hint="Required for emails to US businesses: it is added to the bottom of each one (CAN-SPAM)."
          >
            <textarea
              className={cn(input, "min-h-20")}
              value={f.business_address ?? ""}
              onChange={txt("business_address")}
            />
          </Field>
          <Field label="Payment instructions (shown on invoices)">
            <textarea
              className={cn(input, "min-h-20")}
              value={f.payment_instructions ?? ""}
              onChange={txt("payment_instructions")}
              placeholder="Bank, account number, branch code, reference"
            />
          </Field>
        </div>
      </Card>
      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card/95 p-3 shadow-[var(--shadow-card)] backdrop-blur">
        <button className={btn.primary} disabled={!!busy} onClick={() => run("save", save)}>
          {busy ? "Saving…" : "Save settings"}
        </button>
        <span className="text-xs text-muted-foreground">Last saved {when(initial.updated_at)}</span>
        <div className="w-full sm:w-auto sm:flex-1">{view}</div>
      </div>
    </>
  );
}

function PricingRules() {
  const rules = useDb(["pricing"], () =>
    supabase.from("pricing_rules").select("*").order("base_price", { ascending: false }),
  );
  const [edits, setEdits] = useState<Record<string, Partial<PricingRule>>>({});
  const { run, busy, view } = useAction();
  const val = <K extends keyof PricingRule>(r: PricingRule, k: K) =>
    (edits[r.service_slug]?.[k] ?? r[k]) as PricingRule[K];
  const set = (slug: string, k: keyof PricingRule, v: unknown) =>
    setEdits((e) => ({ ...e, [slug]: { ...e[slug], [k]: v } }));
  return (
    <Card
      title="Approved price list"
      action={
        Object.keys(edits).length > 0 && (
          <button
            className={btn.primary}
            disabled={!!busy}
            onClick={() =>
              run("pricing", async () => {
                for (const [slug, patch] of Object.entries(edits)) {
                  const r = await supabase
                    .from("pricing_rules")
                    .update(patch)
                    .eq("service_slug", slug);
                  if (r.error) throw new Error(`${slug}: ${r.error.message}`);
                }
                setEdits({});
                return "Price list saved";
              })
            }
          >
            Save prices
          </button>
        )
      }
    >
      <p className="mb-3 text-sm text-muted-foreground">
        JONES and JJ only quote from this list. The minimum price and cost + margin floor are never
        undercut without your approval.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="py-2">Service</th>
              <th>List price (R)</th>
              <th>Minimum (R)</th>
              <th>Est. hours</th>
              <th>Active</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(rules.data ?? []).map((r) => (
              <tr key={r.service_slug}>
                <td className="py-2 pr-2 font-medium">{r.label}</td>
                <td className="pr-2">
                  <input
                    className={input}
                    type="number"
                    min={1}
                    value={val(r, "base_price")}
                    onChange={(e) => set(r.service_slug, "base_price", Number(e.target.value))}
                  />
                </td>
                <td className="pr-2">
                  <input
                    className={input}
                    type="number"
                    min={1}
                    value={val(r, "min_price")}
                    onChange={(e) => set(r.service_slug, "min_price", Number(e.target.value))}
                  />
                </td>
                <td className="pr-2">
                  <input
                    className={input}
                    type="number"
                    min={1}
                    step="0.5"
                    value={val(r, "est_hours")}
                    onChange={(e) => set(r.service_slug, "est_hours", Number(e.target.value))}
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={val(r, "active")}
                    onChange={(e) => set(r.service_slug, "active", e.target.checked)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {view && <div className="mt-3">{view}</div>}
    </Card>
  );
}

function Integrations() {
  const q = useQuery({ queryKey: ["integrations"], queryFn: () => getIntegrations() });
  const { run, busy, view } = useAction();
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return (
    <Card title="Integrations">
      <p className="mb-3 text-sm text-muted-foreground">
        Keys live only in your app's secrets (server side) — they are never shown here or sent to
        the browser. A channel is only used when it is connected.
      </p>
      {view && <div className="mb-3">{view}</div>}
      {q.error && <Notice tone="error">{(q.error as Error).message}</Notice>}
      <ul className="space-y-3">
        {(q.data ?? []).map((it) => {
          const Icon = !it.configured
            ? CircleDashed
            : it.lastStatus === "error"
              ? CircleAlert
              : CheckCircle2;
          return (
            <li key={it.id} className="rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Icon
                  className={cn(
                    "h-5 w-5",
                    !it.configured
                      ? "text-muted-foreground"
                      : it.lastStatus === "error"
                        ? "text-destructive"
                        : "text-emerald-600",
                  )}
                />
                <span className="font-semibold">{it.label}</span>
                {it.configured ? (
                  <Badge tone={it.lastStatus === "error" ? "red" : "green"}>
                    {it.lastStatus === "error" ? "Error" : "Configured"}
                  </Badge>
                ) : (
                  <Badge>Needs credentials</Badge>
                )}
                <span className="flex-1" />
                {it.configured && (
                  <button
                    className={btn.outline}
                    disabled={!!busy}
                    onClick={() =>
                      run(
                        it.id,
                        () => testIntegration({ data: { id: it.id as "gmail" } }),
                        (r) => (r as { detail: string }).detail,
                      )
                    }
                  >
                    Test
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{it.note}</p>
              {it.needs.length > 0 && (
                <p className="mt-1 flex flex-wrap items-center gap-1 text-xs">
                  Missing secrets:{" "}
                  {it.needs.map((n) => (
                    <code key={n} className="break-all rounded bg-muted px-1">
                      {n}
                    </code>
                  ))}
                </p>
              )}
              {it.lastDetail && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Last check {when(it.checkedAt)}: {it.lastDetail}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-4 space-y-1 rounded-xl bg-muted p-3 text-xs">
        <div>
          <span className="font-semibold">Meta webhook URL:</span>{" "}
          <code className="break-all">{origin}/api/webhooks/meta</code>
        </div>
        <div>
          <span className="font-semibold">Scheduler URL (POST, every 5 minutes):</span>{" "}
          <code className="break-all">{origin}/api/cron/tick</code>
        </div>
      </div>
    </Card>
  );
}

const MARKET_SERVICES: Record<string, string> = Object.fromEntries(
  SERVICES.map((x) => [x.slug, x.title]),
);

function MarketPrices() {
  const rows = useDb(["market-prices"], () =>
    supabase
      .from("market_prices")
      .select("*")
      .order("country")
      .order("base_price", { ascending: false }),
  );
  const [edits, setEdits] = useState<Record<string, { base_price?: number; min_price?: number }>>(
    {},
  );
  const { run, busy, view } = useAction();
  const key = (r: { country: string; service_slug: string }) => `${r.country}:${r.service_slug}`;
  return (
    <Card
      title="UAE and USA prices"
      action={
        Object.keys(edits).length > 0 && (
          <button
            className={btn.primary}
            disabled={!!busy}
            onClick={() =>
              run("market-prices", async () => {
                for (const [k, patch] of Object.entries(edits)) {
                  const [country, slug] = k.split(":");
                  const r = await supabase
                    .from("market_prices")
                    .update(patch)
                    .eq("country", country!)
                    .eq("service_slug", slug!);
                  if (r.error) throw new Error(`${k}: ${r.error.message}`);
                }
                setEdits({});
                await rows.refetch();
                return "Prices saved";
              })
            }
          >
            Save prices
          </button>
        )
      }
    >
      <p className="mb-3 text-sm text-muted-foreground">
        Clients in these countries are quoted in their own currency from this list. South African
        clients use the price list above.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="py-2">Market</th>
              <th>Service</th>
              <th>List price</th>
              <th>Minimum</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(rows.data ?? []).map((r) => {
              const k = key(r);
              return (
                <tr key={k}>
                  <td className="py-2 pr-2 font-medium">
                    {MARKETS[r.country]?.label ?? r.country}
                  </td>
                  <td className="pr-2">{MARKET_SERVICES[r.service_slug] ?? r.service_slug}</td>
                  {(["base_price", "min_price"] as const).map((col) => (
                    <td key={col} className="pr-2">
                      <div className="flex items-center gap-1">
                        <span className="text-xs text-muted-foreground">{r.currency}</span>
                        <input
                          className={input}
                          type="number"
                          min={1}
                          aria-label={`${r.country} ${r.service_slug} ${col}`}
                          value={edits[k]?.[col] ?? r[col]}
                          onChange={(e) =>
                            setEdits((x) => ({
                              ...x,
                              [k]: { ...x[k], [col]: Number(e.target.value) },
                            }))
                          }
                        />
                      </div>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {view && <div className="mt-3">{view}</div>}
    </Card>
  );
}
