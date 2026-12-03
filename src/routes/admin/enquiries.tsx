import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { convertEnquiry } from "@/lib/outreach/admin.functions";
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

export const Route = createFileRoute("/admin/enquiries")({ component: EnquiriesPage });

function EnquiriesPage() {
  const list = useDb(["enquiries"], () =>
    supabase.from("enquiries").select("*").order("created_at", { ascending: false }).limit(200),
  );
  const { run, busy, view } = useAction();
  const nav = useNavigate();
  return (
    <div className="space-y-4">
      <PageHeader
        title="Website enquiries"
        subtitle="Requests submitted through the public Start a Project form. Convert one to add it to the pipeline (the client contacted you, so consent is recorded)."
      />
      {view}
      {!list.data?.length ? (
        <Empty>{list.isLoading ? "Loading…" : "No enquiries yet."}</Empty>
      ) : (
        list.data.map((e) => (
          <Card
            key={e.id}
            title={
              <span className="flex flex-wrap items-center gap-2">
                {e.business_name || e.full_name}
                <Badge>{e.reference}</Badge>
                {e.status === "converted" && <Badge tone="green">In CRM</Badge>}
              </span>
            }
            action={<span className="text-xs text-muted-foreground">{when(e.created_at)}</span>}
          >
            <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
              <div>
                <dt className="inline text-muted-foreground">Name: </dt>
                <dd className="inline">{e.full_name}</dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">Service: </dt>
                <dd className="inline">
                  {e.service}
                  {e.package ? ` · ${e.package}` : ""}
                </dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">Email: </dt>
                <dd className="inline break-all">{e.email}</dd>
              </div>
              <div>
                <dt className="inline text-muted-foreground">WhatsApp: </dt>
                <dd className="inline">{e.whatsapp}</dd>
              </div>
              {e.budget && (
                <div>
                  <dt className="inline text-muted-foreground">Budget: </dt>
                  <dd className="inline">{e.budget}</dd>
                </div>
              )}
              {e.desired_date && (
                <div>
                  <dt className="inline text-muted-foreground">Wanted by: </dt>
                  <dd className="inline">{e.desired_date}</dd>
                </div>
              )}
            </dl>
            <p className="mt-2 whitespace-pre-wrap text-sm">{e.description}</p>
            <div className="mt-3">
              <button
                className={btn.primary}
                disabled={!!busy}
                onClick={() =>
                  run(e.id, async () => {
                    const r = await convertEnquiry({ data: { enquiryId: e.id } });
                    await nav({ to: "/admin/leads/$id", params: { id: r.leadId } });
                    return r.created ? "Added to the CRM" : "Already in the CRM";
                  })
                }
              >
                {e.status === "converted" ? "Open in CRM" : "Add to pipeline"}
              </button>
            </div>
          </Card>
        ))
      )}
      <p className="text-xs text-muted-foreground">
        Tip: open any lead from{" "}
        <Link to="/admin/leads" className="underline">
          Leads & CRM
        </Link>
        .
      </p>
    </div>
  );
}
