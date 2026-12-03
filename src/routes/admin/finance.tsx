import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { invoiceFromQuote, recordPayment } from "@/lib/outreach/admin.functions";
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
  Stat,
  useAction,
  useDb,
  when,
} from "@/components/admin/kit";

export const Route = createFileRoute("/admin/finance")({ component: Finance });

const QUOTE_TONE = {
  draft: "gray",
  pending_approval: "amber",
  sent: "blue",
  accepted: "green",
  declined: "red",
  expired: "gray",
} as const;
const INV_TONE = {
  draft: "gray",
  issued: "blue",
  partially_paid: "amber",
  paid: "green",
  overdue: "red",
  void: "gray",
} as const;

function Finance() {
  const quotes = useDb(["quotes"], () =>
    supabase
      .from("quotes")
      .select("*, lead:leads(id,business_name)")
      .order("created_at", { ascending: false })
      .limit(200),
  );
  const invoices = useDb(["invoices"], () =>
    supabase
      .from("invoices")
      .select("*, lead:leads(id,business_name)")
      .order("created_at", { ascending: false })
      .limit(200),
  );
  const settings = useDb(["settings-pay"], () =>
    supabase
      .from("outreach_settings")
      .select("payment_instructions,business_address")
      .eq("id", 1)
      .single(),
  );
  const { run, busy, view } = useAction();
  const inv = invoices.data ?? [];
  const live = inv.filter((i) => i.status !== "void");
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="space-y-5">
      <PageHeader
        title="Quotes & invoices"
        subtitle="JONES prepares; you approve. Payments are only recorded when you confirm them — nothing is marked paid automatically."
      />
      {view}
      {!settings.data?.payment_instructions && (
        <Notice tone="warn">
          Add your banking/payment instructions under{" "}
          <Link to="/admin/settings" className="underline">
            Command Centre
          </Link>{" "}
          so invoices show clients how to pay.
        </Notice>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Invoiced"
          value={cashTotals(
            live,
            (i) => Number(i.total),
            (i) => i.currency,
          )}
        />
        <Stat
          label="Collected"
          value={cashTotals(
            live,
            (i) => Number(i.amount_paid),
            (i) => i.currency,
          )}
          tone="good"
        />
        <Stat
          label="Outstanding"
          value={cashTotals(
            live,
            (i) => Math.max(0, Number(i.total) - Number(i.amount_paid)),
            (i) => i.currency,
          )}
          tone="warn"
        />
        <Stat
          label="Overdue"
          value={live.filter((i) => i.status !== "paid" && i.due_date && i.due_date < today).length}
        />
      </div>
      <Card title="Invoices">
        {!inv.length ? (
          <Empty>No invoices yet. Create one from an accepted quote below.</Empty>
        ) : (
          <ul className="divide-y divide-border">
            {inv.map((i) => (
              <InvoiceRow
                key={i.id}
                i={i}
                overdue={i.status !== "paid" && !!i.due_date && i.due_date < today}
                payment={settings.data?.payment_instructions ?? null}
              />
            ))}
          </ul>
        )}
      </Card>
      <Card title="Quotes">
        {!quotes.data?.length ? (
          <Empty>
            No quotes yet. JONES drafts one when a client asks, or use “Draft quote” on a lead.
          </Empty>
        ) : (
          <ul className="divide-y divide-border">
            {quotes.data.map((q) => {
              const hasInvoice = inv.some((i) => i.quote_id === q.id);
              return (
                <li key={q.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{q.number}</span>
                      <Badge tone={QUOTE_TONE[q.status as keyof typeof QUOTE_TONE] ?? "gray"}>
                        {q.status.replace("_", " ")}
                      </Badge>
                    </div>
                    {q.lead && (
                      <Link
                        to="/admin/leads/$id"
                        params={{ id: q.lead.id }}
                        className="text-muted-foreground hover:underline"
                      >
                        {q.lead.business_name}
                      </Link>
                    )}
                  </div>
                  <span className="font-semibold">{cash(q.total, q.currency)}</span>
                  <span className="text-xs text-muted-foreground">{when(q.created_at)}</span>
                  {q.status === "pending_approval" && (
                    <Link to="/admin/approvals" className={btn.outline}>
                      Review
                    </Link>
                  )}
                  {(q.status === "sent" || q.status === "accepted") && !hasInvoice && (
                    <button
                      className={btn.primary}
                      disabled={!!busy}
                      onClick={() =>
                        run(
                          q.id,
                          () => invoiceFromQuote({ data: { quoteId: q.id } }),
                          (n) => `Invoice ${String(n)} created`,
                        )
                      }
                    >
                      Client accepted → invoice
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

type InvoiceWithLead = {
  id: string;
  number: string;
  total: number;
  amount_paid: number;
  status: string;
  due_date: string | null;
  items: unknown;
  currency: string;
  lead: { id: string; business_name: string } | null;
};

function InvoiceRow({
  i,
  overdue,
  payment,
}: {
  i: InvoiceWithLead;
  overdue: boolean;
  payment: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(
    String(Math.max(0, Number(i.total) - Number(i.amount_paid))),
  );
  const [method, setMethod] = useState("EFT");
  const [reference, setReference] = useState("");
  const { run, busy, view } = useAction();
  const text = `Invoice ${i.number}\n${(i.items as { description: string; unit_price: number }[]).map((it) => `${it.description}: ${cash(it.unit_price, i.currency)}`).join("\n")}\nTotal: ${cash(i.total, i.currency)} (${i.currency})${i.due_date ? `\nDue: ${i.due_date}` : ""}${payment ? `\n\nHow to pay:\n${payment}` : ""}`;
  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{i.number}</span>
            <Badge tone={overdue ? "red" : (INV_TONE[i.status as keyof typeof INV_TONE] ?? "gray")}>
              {overdue ? "overdue" : i.status.replace("_", " ")}
            </Badge>
          </div>
          {i.lead && (
            <Link
              to="/admin/leads/$id"
              params={{ id: i.lead.id }}
              className="text-muted-foreground hover:underline"
            >
              {i.lead.business_name}
            </Link>
          )}
        </div>
        <span>
          {cash(i.amount_paid, i.currency)} /{" "}
          <span className="font-semibold">{cash(i.total, i.currency)}</span>
        </span>
        <span className="text-xs text-muted-foreground">Due {i.due_date ?? "—"}</span>
        <button className={btn.outline} onClick={() => void navigator.clipboard?.writeText(text)}>
          Copy invoice text
        </button>
        {i.status !== "paid" && i.status !== "void" && (
          <button className={btn.primary} onClick={() => setOpen(!open)}>
            Record payment
          </button>
        )}
      </div>
      {open && (
        <div className="mt-3 grid gap-2 rounded-xl bg-muted p-3 sm:grid-cols-4">
          <Field label="Amount (R)">
            <input
              className={input}
              type="number"
              min={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Method">
            <input className={input} value={method} onChange={(e) => setMethod(e.target.value)} />
          </Field>
          <Field label="Reference">
            <input
              className={input}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
          <div className="flex items-end">
            <button
              className={btn.primary}
              disabled={!!busy || !(Number(amount) > 0)}
              onClick={async () => {
                await run("pay", () =>
                  recordPayment({
                    data: {
                      invoiceId: i.id,
                      amount: Number(amount),
                      method,
                      ...(reference ? { reference } : {}),
                    },
                  }),
                );
                setOpen(false);
              }}
            >
              I received this payment
            </button>
          </div>
        </div>
      )}
      {view && <div className="mt-2">{view}</div>}
    </li>
  );
}
