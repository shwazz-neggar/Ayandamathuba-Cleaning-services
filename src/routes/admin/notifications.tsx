import { createFileRoute, Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import {
  Badge,
  btn,
  Card,
  Empty,
  PageHeader,
  useAction,
  useDb,
  when,
} from "@/components/admin/kit";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/notifications")({ component: NotificationsPage });

const KIND: Record<string, string> = {
  new_response: "New reply",
  hot_prospect: "Hot prospect",
  hot_lead: "High-potential lead",
  quote_request: "Quote request",
  ready_to_buy: "Ready to buy",
  approval_needed: "Approval needed",
  escalation: "Needs you",
  invoice_created: "Invoice",
  integration_failed: "Integration problem",
  agent_error: "Agent error",
  daily_report: "Daily report",
  reply_needed: "Reply needed",
};

function NotificationsPage() {
  const list = useDb(
    ["notifications"],
    () =>
      supabase
        .from("notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200),
    { refetchInterval: 20_000 },
  );
  const { run, view } = useAction();
  const unread = (list.data ?? []).filter((n) => !n.read_at).map((n) => n.id);
  const markRead = (ids: string[]) =>
    run("read", async () => {
      const r = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .in("id", ids);
      if (r.error) throw new Error(r.error.message);
      return "Marked as read";
    });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Notifications"
        actions={
          unread.length > 0 && (
            <button className={btn.outline} onClick={() => markRead(unread)}>
              Mark all read
            </button>
          )
        }
      />
      {view}
      <Card>
        {!list.data?.length ? (
          <Empty>No notifications yet.</Empty>
        ) : (
          <ul className="divide-y divide-border">
            {list.data.map((n) => (
              <li key={n.id} className={cn("flex gap-3 py-3", !n.read_at && "font-medium")}>
                <span
                  className={cn(
                    "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                    n.read_at
                      ? "bg-transparent"
                      : n.priority === "high"
                        ? "bg-destructive"
                        : "bg-primary",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        n.priority === "high" ? "red" : n.priority === "normal" ? "blue" : "gray"
                      }
                    >
                      {KIND[n.kind] ?? n.kind}
                    </Badge>
                    {n.lead_id ? (
                      <Link
                        to="/admin/leads/$id"
                        params={{ id: n.lead_id }}
                        className="hover:underline"
                      >
                        {n.title}
                      </Link>
                    ) : (
                      <span>{n.title}</span>
                    )}
                  </div>
                  {n.body && (
                    <p className="mt-1 whitespace-pre-wrap text-sm font-normal text-muted-foreground">
                      {n.body}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-xs text-muted-foreground">{when(n.created_at)}</span>
                  {!n.read_at && (
                    <button
                      className="text-xs text-primary hover:underline"
                      onClick={() => markRead([n.id])}
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
