import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHero } from "@/components/site/SiteChrome";
import { btnPrimary, container, field } from "@/components/site/ui";

export const Route = createFileRoute("/data-request")({
  head: () => ({
    meta: [
      { title: "Personal Information Requests — WisdomCorp" },
      { name: "description", content: "Request access to, correction of or deletion of your personal information held by WisdomCorp." },
      { property: "og:title", content: "Personal Information Requests — WisdomCorp" },
      { property: "og:description", content: "Exercise your POPIA rights." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DataRequest,
});

const schema = z.object({
  full_name: z.string().trim().min(2, "Please enter your name").max(120),
  email: z.string().trim().email("Please enter a valid email").max(255),
  whatsapp: z.string().trim().regex(/^[+0-9 ()-]{7,30}$/, "Please enter a valid phone number"),
  kind: z.enum(["Access", "Correction", "Deletion", "Objection"]),
  details: z.string().trim().min(20, "Please give at least 20 characters of detail").max(2000),
});

function DataRequest() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "sending" | "error">("idle");
  const [ref, setRef] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state === "sending") return;
    const r = schema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!r.success) {
      const errs: Record<string, string> = {};
      r.error.issues.forEach((i) => (errs[String(i.path[0])] ??= i.message));
      return setErrors(errs);
    }
    setErrors({});
    setState("sending");
    const { data, error } = await supabase.rpc("submit_enquiry", {
      _full_name: r.data.full_name, _business_name: "", _email: r.data.email, _whatsapp: r.data.whatsapp,
      _service: `Personal information request: ${r.data.kind}`, _package: "", _budget: "", _website_url: "",
      _desired_date: null as unknown as string, _description: r.data.details, _requirements: "", _consent: true,
    });
    if (error || !data) return setState("error");
    setRef(data);
  }

  return (
    <>
      <PageHero eyebrow="POPIA" title="Personal information requests" intro="Ask to access, correct or delete the personal information WisdomCorp holds about you. We may need to verify your identity before acting on a request." />
      <section className="bg-surface py-16 sm:py-24">
        <div className={`${container} max-w-2xl`}>
          {ref ? (
            <div className="rounded-2xl bg-background p-10 text-center shadow-card">
              <h2 className="text-2xl font-semibold">Request received</h2>
              <p className="mt-3 text-muted-foreground">Your reference is <strong className="text-primary">{ref}</strong>. We'll respond using the details you provided.</p>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="space-y-5 rounded-2xl bg-background p-6 shadow-card sm:p-10">
              {([["full_name", "Full name", "text"], ["email", "Email", "email"], ["whatsapp", "Phone / WhatsApp", "tel"]] as const).map(([n, l, t]) => (
                <label key={n} className="block"><span className="mb-2 block text-sm font-semibold">{l}</span><input name={n} type={t} className={field} />{errors[n] && <span className="mt-1 block text-sm text-destructive">{errors[n]}</span>}</label>
              ))}
              <label className="block"><span className="mb-2 block text-sm font-semibold">Request type</span>
                <select name="kind" className={field}>{["Access", "Correction", "Deletion", "Objection"].map((k) => <option key={k}>{k}</option>)}</select>
              </label>
              <label className="block"><span className="mb-2 block text-sm font-semibold">Details</span><textarea name="details" rows={5} className={field} />{errors["details"] && <span className="mt-1 block text-sm text-destructive">{errors["details"]}</span>}</label>
              <p className="text-xs text-muted-foreground">Your details are used only to process this request.</p>
              {state === "error" && <p role="alert" className="text-sm text-destructive">We couldn't submit your request. Please try again.</p>}
              <button type="submit" name="consent" disabled={state === "sending"} className={btnPrimary}>{state === "sending" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Submit request</button>
            </form>
          )}
        </div>
      </section>
    </>
  );
}
