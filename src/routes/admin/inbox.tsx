import { createFileRoute, Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { Badge, Card, Empty, PageHeader, useDb, when } from "@/components/admin/kit";

export const Route = createFileRoute("/admin/inbox")({ component: InboxPage });

function InboxPage() {
  const convs = useDb(
    ["inbox"],
    () =>
      supabase
        .from("conversations")
        .select(
          "id,channel,contact_address,status,last_inbound_at,last_message_at,lead:leads(id,business_name,stage,needs_human)",
        )
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(200),
    { refetchInterval: 15_000 },
  );
  const latest = useDb(
    ["inbox-latest"],
    () =>
      supabase
        .from("messages")
        .select("conversation_id,body,direction,created_at")
        .order("created_at", { ascending: false })
        .limit(400),
    { refetchInterval: 15_000 },
  );
  const last = new Map<string, { body: string; direction: string }>();
  for (const m of latest.data ?? [])
    if (!last.has(m.conversation_id)) last.set(m.conversation_id, m);
  const rows = [...(convs.data ?? [])].sort(
    (a, b) => Number(b.status === "needs_human") - Number(a.status === "needs_human"),
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Inbox"
        subtitle="All conversations across email, WhatsApp, Messenger and Instagram. Ones that need you are at the top."
      />
      <Card>
        {!rows.length ? (
          <Empty>{convs.isLoading ? "Loading…" : "No conversations yet."}</Empty>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((c) => {
              const m = last.get(c.id);
              return (
                <li key={c.id}>
                  <Link
                    to="/admin/leads/$id"
                    params={{ id: c.lead?.id ?? "" }}
                    className="flex items-start gap-3 py-3 hover:bg-muted/50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">
                          {c.lead?.business_name ?? c.contact_address}
                        </span>
                        <Badge>{c.channel}</Badge>
                        {c.status === "needs_human" && <Badge tone="amber">Needs you</Badge>}
                        {c.status === "closed" && <Badge tone="gray">Closed</Badge>}
                      </div>
                      {m && (
                        <p className="mt-0.5 truncate text-sm text-muted-foreground">
                          {m.direction === "inbound" ? "↩ " : "→ "}
                          {m.body}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {when(c.last_message_at)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
