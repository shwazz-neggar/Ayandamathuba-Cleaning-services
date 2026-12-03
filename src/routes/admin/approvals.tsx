import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { decideApproval } from "@/lib/outreach/admin.functions";
import {
  Badge,
  btn,
  Card,
  Empty,
  input,
  PageHeader,
  rand,
  useAction,
  useDb,
  when,
} from "@/components/admin/kit";

export const Route = createFileRoute("/admin/approvals")({ component: Approvals });

const KIND_LABEL: Record<string, string> = {
  send_message: "Message",
  discount: "Discount beyond limit",
  high_value: "High-value deal",
  contract: "Contract",
  refund: "Refund",
  dispute: "Dispute",
  unusual: "Unusual request",
  quote: "Quotation",
  strategy_change: "Strategy change",
};

function Approvals() {
  const list = useDb(
    ["approvals"],
    () =>
      supabase
        .from("approvals")
        .select(
          "*, lead:leads(id,business_name,stage,recommended_price,min_price), message:messages(id,channel,kind,subject,body,agent,status)",
        )
        .eq("status", "pending")
        .order("created_at", { ascending: true }),
    { refetchInterval: 20_000 },
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Approvals"
        subtitle="Nothing here is sent or agreed until you approve it. Opt-outs and platform rules are re-checked at the moment of sending."
      />
      {list.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !list.data?.length ? (
        <Empty>All clear — nothing waiting for you.</Empty>
      ) : (
        list.data.map((a) => <ApprovalCard key={a.id} a={a as unknown as ApprovalRow} />)
      )}
    </div>
  );
}

type ApprovalRow = {
  id: string;
  kind: string;
  title: string;
  reason: string;
  payload: Record<string, unknown>;
  created_at: string;
  lead: {
    id: string;
    business_name: string;
    stage: string;
    recommended_price: number | null;
    min_price: number | null;
  } | null;
  message: {
    id: string;
    channel: string;
    kind: string;
    subject: string | null;
    body: string;
    agent: string | null;
    status: string;
  } | null;
};

function ApprovalCard({ a }: { a: ApprovalRow }) {
  const [body, setBody] = useState(a.message?.body ?? "");
  const [subject, setSubject] = useState(a.message?.subject ?? "");
  const quoteId =
    typeof a.payload?.["quote_id"] === "string" ? (a.payload["quote_id"] as string) : null;
  const quote = useDb(
    ["quote", quoteId],
    () =>
      supabase
        .from("quotes")
        .select("number,items,total,valid_until,notes")
        .eq("id", quoteId!)
        .single(),
    { enabled: !!quoteId },
  );
  const { run, busy, view } = useAction();
  const edited = !!a.message && (body !== a.message.body || subject !== (a.message.subject ?? ""));
  const isHigh = a.kind !== "send_message" && a.kind !== "quote";
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone={isHigh ? "red" : "blue"}>{KIND_LABEL[a.kind] ?? a.kind}</Badge>
          {a.lead ? (
            <Link to="/admin/leads/$id" params={{ id: a.lead.id }} className="hover:underline">
              {a.lead.business_name}
            </Link>
          ) : (
            a.title
          )}
        </span>
      }
      action={<span className="text-xs text-muted-foreground">{when(a.created_at)}</span>}
    >
      <p className="mb-3 text-sm text-muted-foreground">
        <span className="font-semibold text-foreground">Why: </span>
        {a.reason}
      </p>
      {a.message && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            <Badge>{a.message.channel}</Badge>
            <Badge>{a.message.kind.replace("_", " ")}</Badge>
            {a.message.agent && <Badge tone="navy">{a.message.agent}</Badge>}
            {a.lead?.recommended_price != null && (
              <span>
                Price {rand(a.lead.recommended_price)} · floor {rand(a.lead.min_price)}
              </span>
            )}
          </div>
          {a.message.channel === "email" && (
            <input
              className={input}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject"
            />
          )}
          <textarea
            className={`${input} min-h-40 font-[inherit]`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
      )}
      {quote.data && (
        <div className="rounded-xl bg-muted p-3 text-sm">
          <div className="font-semibold">Quote {quote.data.number}</div>
          {(quote.data.items as { description: string; unit_price: number }[]).map((it, i) => (
            <div key={i} className="flex justify-between">
              <span>{it.description}</span>
              <span>{rand(it.unit_price)}</span>
            </div>
          ))}
          <div className="mt-1 flex justify-between border-t border-border pt-1 font-semibold">
            <span>Total</span>
            <span>{rand(quote.data.total)}</span>
          </div>
          {quote.data.notes && (
            <div className="mt-1 text-xs text-muted-foreground">{quote.data.notes}</div>
          )}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          className={btn.primary}
          disabled={!!busy}
          onClick={() =>
            run("approve", () =>
              decideApproval({
                data: {
                  approvalId: a.id,
                  decision: "approve",
                  ...(edited ? { editedBody: body, editedSubject: subject } : {}),
                },
              }),
            )
          }
        >
          {busy === "approve"
            ? "Sending…"
            : a.message
              ? edited
                ? "Save edits & send"
                : "Approve & send"
              : "Approve"}
        </button>
        <button
          className={btn.danger}
          disabled={!!busy}
          onClick={() =>
            run("reject", () => decideApproval({ data: { approvalId: a.id, decision: "reject" } }))
          }
        >
          Reject
        </button>
      </div>
      {view && <div className="mt-3">{view}</div>}
    </Card>
  );
}
