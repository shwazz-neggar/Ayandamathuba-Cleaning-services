/** Small, brand-consistent building blocks for the owner's Command Centre. */
import { useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { createContext, useContext, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { STAGE_LABELS, type Stage } from "@/lib/outreach/types";

export const btn = {
  primary:
    "inline-flex items-center justify-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:brightness-110 disabled:pointer-events-none disabled:opacity-50",
  outline:
    "inline-flex items-center justify-center gap-2 rounded-full border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground transition hover:border-primary hover:text-primary disabled:pointer-events-none disabled:opacity-50",
  danger:
    "inline-flex items-center justify-center gap-2 rounded-full border border-destructive/40 px-4 py-2 text-sm font-semibold text-destructive transition hover:bg-destructive hover:text-destructive-foreground disabled:opacity-50",
  ghost:
    "inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
};
export const input =
  "w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/10";
export const label =
  "mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground";

export function Card({
  title,
  action,
  children,
  className,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5",
        className,
      )}
    >
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && (
            <h2 className="font-display text-base font-semibold text-foreground">{title}</h2>
          )}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({
  label: l,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: string | undefined;
  tone?: "good" | "warn" | undefined;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{l}</div>
      <div
        className={cn(
          "mt-1 font-display text-2xl font-semibold",
          tone === "warn"
            ? "text-amber-600"
            : tone === "good"
              ? "text-emerald-600"
              : "text-foreground",
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

const TONES: Record<string, string> = {
  blue: "bg-primary/10 text-primary",
  green: "bg-emerald-500/10 text-emerald-700",
  amber: "bg-amber-500/15 text-amber-700",
  red: "bg-destructive/10 text-destructive",
  gray: "bg-muted text-muted-foreground",
  navy: "bg-navy text-navy-foreground",
};
export function Badge({
  children,
  tone = "gray",
}: {
  children: ReactNode;
  tone?: keyof typeof TONES | undefined;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold",
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

const STAGE_TONE: Record<string, keyof typeof TONES> = {
  new: "gray",
  researched: "gray",
  qualified: "blue",
  contacted: "blue",
  replied: "amber",
  interested: "amber",
  negotiating: "amber",
  won: "green",
  lost: "red",
};
export const StageBadge = ({ stage }: { stage: string }) => (
  <Badge tone={STAGE_TONE[stage] ?? "gray"}>{STAGE_LABELS[stage as Stage] ?? stage}</Badge>
);

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "warn" | "error" | "ok";
  children: ReactNode;
}) {
  const c = {
    info: "border-primary/20 bg-primary/5 text-foreground",
    warn: "border-amber-500/30 bg-amber-500/10 text-amber-900",
    error: "border-destructive/30 bg-destructive/10 text-destructive",
    ok: "border-emerald-500/30 bg-emerald-500/10 text-emerald-800",
  }[tone];
  return <div className={cn("rounded-xl border px-3 py-2 text-sm", c)}>{children}</div>;
}

import { money } from "@/lib/outreach/markets";
export { money };

export type Position = "owner" | "manager" | "sales" | "finance" | "viewer";
export type Area = "read" | "crm" | "finance" | "approve" | "settings";
export type Me = {
  userId: string;
  position: Position;
  displayName: string | null;
  email: string | null;
};
/** Mirrors team_can() in the database. Only hides buttons; the server re-checks everything. */
export function canDo(position: Position | null | undefined, area: Area): boolean {
  if (!position) return false;
  if (position === "owner") return true;
  const allowed: Record<Exclude<Position, "owner">, Area[]> = {
    manager: ["read", "crm", "finance", "approve"],
    sales: ["read", "crm"],
    finance: ["read", "finance"],
    viewer: ["read"],
  };
  return allowed[position].includes(area);
}
export const POSITION_LABEL: Record<Position, string> = {
  owner: "Owner",
  manager: "Manager",
  sales: "Sales",
  finance: "Finance",
  viewer: "Viewer",
};
const MeContext = createContext<Me | null>(null);
export const MeProvider = MeContext.Provider;
export function useMe(): Me {
  return useContext(MeContext) ?? { userId: "", position: "owner", displayName: null, email: null };
}
export const useCan = (area: Area) => canDo(useMe().position, area);

/** Amount in its own currency; "—" when empty. */
export const cash = (n: number | string | null | undefined, currency: string | null | undefined) =>
  n == null || n === "" ? "—" : money(Number(n), currency ?? "ZAR");

/** Totals per currency, e.g. "R12 000 · $3,500". Never adds different currencies together. */
export function cashTotals<T>(
  rows: T[],
  amount: (r: T) => number,
  currency: (r: T) => string | null,
) {
  const by = new Map<string, number>();
  for (const r of rows) {
    const c = currency(r) ?? "ZAR";
    by.set(c, (by.get(c) ?? 0) + (Number(amount(r)) || 0));
  }
  if (!by.size) return money(0, "ZAR");
  return [...by.entries()].map(([c, n]) => money(n, c)).join(" · ");
}

export const rand = (n: number | string | null | undefined) =>
  n == null || n === ""
    ? "—"
    : `R${Number(n).toLocaleString("en-ZA", { maximumFractionDigits: 0 })}`;
export const when = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return d.toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "short",
    year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
};

/** Supabase query hook: throws readable errors, optional polling. */
export function useDb<R extends { data: unknown; error: { message: string } | null }>(
  key: QueryKey,
  fn: () => PromiseLike<R>,
  opts: { refetchInterval?: number; enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: key,
    queryFn: async (): Promise<NonNullable<R["data"]> | null> => {
      const r = await fn();
      if (r.error) throw new Error(r.error.message);
      return (r.data ?? null) as NonNullable<R["data"]> | null;
    },
    ...(opts.refetchInterval ? { refetchInterval: opts.refetchInterval } : {}),
    ...(opts.enabled === false ? { enabled: false } : {}),
  });
}

/** Runs an action, shows its result, and refreshes data. */
export function useAction() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  async function run(id: string, fn: () => Promise<unknown>, okText?: (r: unknown) => string) {
    setBusy(id);
    setMsg(null);
    try {
      const r = await fn();
      const text = okText
        ? okText(r)
        : typeof r === "string"
          ? r
          : r && typeof r === "object" && "message" in r
            ? String((r as { message: unknown }).message)
            : "Done";
      const failed =
        !!r && typeof r === "object" && "ok" in r && (r as { ok: unknown }).ok === false;
      setMsg({ tone: failed ? "error" : "ok", text });
      await qc.invalidateQueries();
      return r;
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
      return null;
    } finally {
      setBusy(null);
    }
  }
  const view = msg ? (
    <Notice tone={msg.tone === "ok" ? "ok" : "error"}>
      <div className="flex items-start justify-between gap-3">
        <span>{msg.text}</span>
        <button className="text-xs opacity-70 hover:opacity-100" onClick={() => setMsg(null)}>
          Dismiss
        </button>
      </div>
    </Notice>
  ) : null;
  return { run, busy, view };
}

export function Field({
  label: l,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: ReactNode | undefined;
}) {
  return (
    <label className="block">
      <span className={label}>{l}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}
