import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  Bell,
  Bot,
  CheckSquare,
  Gauge,
  Inbox,
  LogOut,
  Mail,
  Menu,
  Receipt,
  Settings2,
  Users,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { claimAdmin, whoAmI } from "@/lib/outreach/admin.functions";
import { btn, input, Notice } from "@/components/admin/kit";
import { Logo } from "@/components/site/Logo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Command Centre — WisdomCorp" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: AdminLayout,
});

const NAV = [
  { to: "/admin", label: "Dashboard", icon: Gauge, exact: true },
  { to: "/admin/approvals", label: "Approvals", icon: CheckSquare, badge: "approvals" },
  { to: "/admin/inbox", label: "Inbox", icon: Inbox, badge: "inbox" },
  { to: "/admin/leads", label: "Leads & CRM", icon: Users },
  { to: "/admin/finance", label: "Quotes & invoices", icon: Receipt },
  { to: "/admin/agents", label: "Agents", icon: Bot },
  { to: "/admin/enquiries", label: "Website enquiries", icon: Mail },
  { to: "/admin/notifications", label: "Notifications", icon: Bell, badge: "notifications" },
  { to: "/admin/settings", label: "Command Centre", icon: Settings2 },
] as const;

function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}

function AdminLayout() {
  const session = useSession();
  const me = useQuery({
    queryKey: ["whoami", session?.user.id],
    queryFn: () => whoAmI(),
    enabled: !!session,
    retry: false,
  });

  if (session === undefined || (session && me.isLoading))
    return (
      <Shell>
        <p className="p-8 text-center text-sm text-muted-foreground">Loading…</p>
      </Shell>
    );
  if (!session)
    return (
      <Shell>
        <SignIn />
      </Shell>
    );
  if (me.error)
    return (
      <Shell>
        <div className="mx-auto max-w-md p-6">
          <Notice tone="error">{(me.error as Error).message}</Notice>
        </div>
      </Shell>
    );
  if (!me.data?.isAdmin)
    return (
      <Shell>
        <ClaimAdmin
          adminExists={!!me.data?.adminExists}
          email={session.user.email ?? ""}
          onDone={() => me.refetch()}
        />
      </Shell>
    );
  return <AdminApp email={session.user.email ?? ""} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-surface">
      <div className="bg-navy px-5 py-4">
        <Logo tone="light" />
      </div>
      {children}
    </div>
  );
}

function SignIn() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const r =
      mode === "in"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({
            email,
            password,
            options: { emailRedirectTo: `${window.location.origin}/admin` },
          });
    setBusy(false);
    if (r.error) setMsg({ tone: "error", text: r.error.message });
    else if (mode === "up" && !r.data.session)
      setMsg({ tone: "ok", text: "Check your email to confirm your account, then sign in." });
  }
  return (
    <form
      onSubmit={submit}
      className="mx-4 mt-10 max-w-sm space-y-3 rounded-2xl sm:mx-auto border border-border bg-card p-6 shadow-[var(--shadow-card)]"
    >
      <h1 className="font-display text-xl font-semibold">
        {mode === "in" ? "Sign in to the Command Centre" : "Create the owner account"}
      </h1>
      <input
        className={input}
        type="email"
        required
        autoComplete="email"
        placeholder="Email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <input
        className={input}
        type="password"
        required
        minLength={8}
        autoComplete={mode === "in" ? "current-password" : "new-password"}
        placeholder="Password (8+ characters)"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <button className={cn(btn.primary, "w-full")} disabled={busy}>
        {busy ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}
      </button>
      <button
        type="button"
        className="w-full text-center text-sm text-muted-foreground hover:text-primary"
        onClick={() => setMode(mode === "in" ? "up" : "in")}
      >
        {mode === "in"
          ? "First time? Create the owner account"
          : "Already have an account? Sign in"}
      </button>
    </form>
  );
}

function ClaimAdmin({
  adminExists,
  email,
  onDone,
}: {
  adminExists: boolean;
  email: string;
  onDone: () => void;
}) {
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-4 mt-10 max-w-md space-y-3 rounded-2xl sm:mx-auto border border-border bg-card p-6 shadow-[var(--shadow-card)]">
      <h1 className="font-display text-xl font-semibold">Owner access</h1>
      <p className="text-sm text-muted-foreground">Signed in as {email}.</p>
      {adminExists ? (
        <Notice tone="warn">This account is not an admin. Ask the owner to grant access.</Notice>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            First-time setup: enter the <code>ADMIN_SETUP_CODE</code> you saved in Lovable Cloud
            secrets. This makes your account the owner. It only works once.
          </p>
          <input
            className={input}
            type="password"
            placeholder="Setup code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          {msg && <Notice tone="error">{msg}</Notice>}
          <button
            className={cn(btn.primary, "w-full")}
            disabled={busy || !code}
            onClick={async () => {
              setBusy(true);
              const r = await claimAdmin({ data: { code } }).catch((e: Error) => ({
                ok: false,
                message: e.message,
              }));
              setBusy(false);
              if (r.ok) onDone();
              else setMsg(r.message);
            }}
          >
            Become owner
          </button>
        </>
      )}
      <button
        className={cn(btn.ghost, "w-full justify-center")}
        onClick={() => supabase.auth.signOut()}
      >
        Sign out
      </button>
    </div>
  );
}

function useCounts() {
  return useQuery({
    queryKey: ["nav-counts"],
    queryFn: async () => {
      const [a, i, n] = await Promise.all([
        supabase
          .from("approvals")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
        supabase
          .from("conversations")
          .select("id", { count: "exact", head: true })
          .eq("status", "needs_human"),
        supabase
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .is("read_at", null),
      ]);
      return { approvals: a.count ?? 0, inbox: i.count ?? 0, notifications: n.count ?? 0 };
    },
    refetchInterval: 20_000,
  });
}

/** Browser notifications for new high-priority alerts while the Command Centre is open. */
function useBrowserAlerts() {
  const seen = useRef<string | null>(null);
  const q = useQuery({
    queryKey: ["latest-alerts"],
    queryFn: async () =>
      (
        await supabase
          .from("notifications")
          .select("id,title,body,priority,created_at")
          .in("priority", ["high", "normal"])
          .order("created_at", { ascending: false })
          .limit(5)
      ).data ?? [],
    refetchInterval: 20_000,
  });
  useEffect(() => {
    const rows = q.data;
    if (!rows?.length) return;
    const newest = rows[0]!.created_at;
    if (
      seen.current &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    ) {
      for (const n of rows.filter((r) => r.created_at > seen.current!).reverse())
        new Notification(n.title, { body: n.body ?? "", tag: n.id });
    }
    seen.current = newest;
  }, [q.data]);
}

function AdminApp({ email }: { email: string }) {
  const counts = useCounts();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  useBrowserAlerts();
  useEffect(() => setOpen(false), [path]);
  const nav = (
    <nav className="space-y-0.5">
      {NAV.map((n) => {
        const active = "exact" in n ? path === n.to || path === `${n.to}/` : path.startsWith(n.to);
        const count = "badge" in n ? counts.data?.[n.badge] : 0;
        return (
          <Link
            key={n.to}
            to={n.to}
            className={cn(
              "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
              active
                ? "bg-primary text-primary-foreground"
                : "text-navy-foreground/80 hover:bg-navy-soft hover:text-navy-foreground",
            )}
          >
            <n.icon className="h-4 w-4" />
            <span className="flex-1">{n.label}</span>
            {!!count && (
              <span
                className={cn(
                  "rounded-full px-1.5 text-xs font-bold",
                  active ? "bg-primary-foreground text-primary" : "bg-electric text-navy",
                )}
              >
                {count}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
  return (
    <div className="min-h-screen bg-surface lg:flex">
      <aside className="hidden w-64 shrink-0 flex-col gap-6 bg-navy p-4 lg:flex lg:min-h-screen">
        <Logo tone="light" />
        {nav}
        <div className="mt-auto space-y-2 text-xs text-navy-foreground/60">
          <div className="truncate">{email}</div>
          <button
            className="flex items-center gap-2 hover:text-electric"
            onClick={() => supabase.auth.signOut()}
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </aside>
      <header className="sticky top-0 z-30 flex items-center justify-between bg-navy px-4 py-3 lg:hidden">
        <Logo tone="light" />
        <button aria-label="Menu" className="text-navy-foreground" onClick={() => setOpen(!open)}>
          {open ? <X /> : <Menu />}
        </button>
      </header>
      {open && (
        <div className="fixed inset-x-0 top-[56px] z-20 max-h-[calc(100vh-56px)] overflow-y-auto bg-navy p-4 lg:hidden">
          {nav}
          <button
            className="mt-4 flex items-center gap-2 text-sm text-navy-foreground/70"
            onClick={() => supabase.auth.signOut()}
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
        <Outlet />
      </main>
    </div>
  );
}
