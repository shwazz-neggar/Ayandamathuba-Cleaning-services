import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { z } from "zod";
import { CheckCircle2, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SERVICES } from "@/lib/content";
import { btnOutline, btnPrimary, container, field } from "@/components/site/ui";

const searchSchema = z.object({ service: z.string().max(100).optional(), package: z.string().max(100).optional() });

export const Route = createFileRoute("/start")({
  validateSearch: (s) => searchSchema.parse(s),
  head: () => ({
    meta: [
      { title: "Start Your Project — WisdomCorp" },
      { name: "description", content: "Tell WisdomCorp about your website project and receive a personalised proposal." },
      { property: "og:title", content: "Start Your Project — WisdomCorp" },
      { property: "og:description", content: "Submit your project enquiry in a few minutes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: StartPage,
});

const BUDGETS = ["Under R5 000", "R5 000 – R15 000", "R15 000 – R30 000", "R30 000 – R60 000", "R60 000+", "Not sure yet"];

const formSchema = z.object({
  full_name: z.string().trim().min(2, "Please enter your full name").max(120),
  business_name: z.string().trim().max(160).optional(),
  email: z.string().trim().email("Please enter a valid email address").max(255),
  whatsapp: z.string().trim().regex(/^[+0-9 ()-]{7,30}$/, "Please enter a valid WhatsApp number"),
  service: z.string().min(1, "Please choose a service").max(100),
  package: z.string().max(100).optional(),
  budget: z.string().max(100).optional(),
  website_url: z.union([z.literal(""), z.string().trim().url("Please enter a full URL, e.g. https://example.co.za").max(300)]).optional(),
  desired_date: z.string().optional(),
  description: z.string().trim().min(20, "Please describe your project in at least 20 characters").max(4000),
  requirements: z.string().trim().max(4000).optional(),
  consent: z.literal("on", { errorMap: () => ({ message: "Please confirm you have read the privacy notice" }) }),
});

function StartPage() {
  const search = Route.useSearch();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [serverError, setServerError] = useState("");
  const [reference, setReference] = useState<string | null>(null);
  const lock = useRef(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current) return;
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const parsed = formSchema.safeParse(data);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0])] ??= i.message;
      setErrors(errs);
      document.getElementById(`f-${Object.keys(errs)[0]}`)?.focus();
      return;
    }
    setErrors({});
    lock.current = true;
    setStatus("sending");
    const v = parsed.data;
    const { data: ref, error } = await supabase.rpc("submit_enquiry", {
      _full_name: v.full_name,
      _business_name: v.business_name ?? "",
      _email: v.email,
      _whatsapp: v.whatsapp,
      _service: v.service,
      _package: v.package ?? "",
      _budget: v.budget ?? "",
      _website_url: v.website_url ?? "",
      _desired_date: v.desired_date || (null as unknown as string),
      _description: v.description,
      _requirements: v.requirements ?? "",
      _consent: true,
    });
    lock.current = false;
    if (error || !ref) {
      setStatus("error");
      setServerError("We couldn't submit your enquiry. Please check your details and try again.");
      return;
    }
    setReference(ref);
    window.scrollTo({ top: 0 });
  }

  if (reference) {
    return (
      <section className="bg-surface py-24 sm:py-32">
        <div className={`${container} max-w-2xl text-center`}>
          <CheckCircle2 className="mx-auto h-14 w-14 text-primary" strokeWidth={1.5} />
          <h1 className="mt-6 text-4xl font-semibold">Thank you — your enquiry has been received.</h1>
          <p className="mt-5 text-muted-foreground">Your reference number is</p>
          <p className="mt-2 font-display text-3xl font-semibold tracking-wider text-primary">{reference}</p>
          <p className="mt-6 text-muted-foreground">Keep this reference for your records. We'll review your requirements and get back to you using the contact details you provided.</p>
          <Link to="/" className={`${btnOutline} mt-10`}>Back to home</Link>
        </div>
      </section>
    );
  }

  const err = (k: string) => errors[k] && <p id={`e-${k}`} className="mt-1.5 text-sm text-destructive">{errors[k]}</p>;
  const aria = (k: string) => ({ id: `f-${k}`, name: k, "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `e-${k}` : undefined });

  return (
    <section className="bg-surface py-16 sm:py-24">
      <div className={`${container} grid gap-14 lg:grid-cols-[1fr_1.6fr]`}>
        <div>
          <p className="eyebrow text-primary">Project enquiry</p>
          <h1 className="mt-4 text-4xl font-semibold leading-tight sm:text-5xl">Let's talk about your project.</h1>
          <p className="mt-5 text-muted-foreground">Share the essentials and we'll prepare a personalised proposal. There's no obligation — nothing is agreed until you sign a written agreement.</p>
        </div>
        <form onSubmit={onSubmit} noValidate className="rounded-2xl border border-border bg-background p-6 shadow-card sm:p-10">
          <div className="grid gap-6 sm:grid-cols-2">
            <L label="Full name *">{<input {...aria("full_name")} autoComplete="name" className={field} />}{err("full_name")}</L>
            <L label="Business name">{<input {...aria("business_name")} autoComplete="organization" className={field} />}</L>
            <L label="Email address *">{<input {...aria("email")} type="email" autoComplete="email" className={field} />}{err("email")}</L>
            <L label="WhatsApp number *">{<input {...aria("whatsapp")} type="tel" inputMode="tel" placeholder="+27 ..." className={field} />}{err("whatsapp")}</L>
            <L label="Service required *">
              <select {...aria("service")} defaultValue={search.service ?? ""} className={field}>
                <option value="" disabled>Select a service</option>
                {SERVICES.map((s) => <option key={s.slug}>{s.title}</option>)}
                <option>Other / not sure</option>
              </select>{err("service")}
            </L>
            <L label="Preferred package"><input {...aria("package")} defaultValue={search.package ?? ""} placeholder="Optional" className={field} /></L>
            <L label="Estimated budget">
              <select {...aria("budget")} defaultValue="" className={field}>
                <option value="">Prefer not to say</option>
                {BUDGETS.map((b) => <option key={b}>{b}</option>)}
              </select>
            </L>
            <L label="Desired completion date"><input {...aria("desired_date")} type="date" className={field} /></L>
            <div className="sm:col-span-2"><L label="Existing website URL">{<input {...aria("website_url")} type="url" placeholder="https://" className={field} />}{err("website_url")}</L></div>
            <div className="sm:col-span-2"><L label="Project description *">{<textarea {...aria("description")} rows={5} className={field} placeholder="What does your business do, and what should the website achieve?" />}{err("description")}</L></div>
            <div className="sm:col-span-2"><L label="Additional requirements"><textarea {...aria("requirements")} rows={3} className={field} /></L></div>
          </div>
          <div className="mt-8 rounded-xl bg-surface p-5 text-sm text-muted-foreground">
            We use the information you provide only to respond to your enquiry and prepare a proposal. See our <Link to="/privacy" className="font-semibold text-primary underline">privacy notice</Link> for how we handle personal information.
          </div>
          <label className="mt-5 flex items-start gap-3 text-sm">
            <input type="checkbox" {...aria("consent")} className="mt-1 h-4 w-4 accent-primary" />
            <span>I have read the privacy notice and agree that WisdomCorp may use these details to respond to my enquiry.</span>
          </label>
          {err("consent")}
          {status === "error" && <p role="alert" className="mt-6 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{serverError}</p>}
          <button type="submit" disabled={status === "sending"} className={`${btnPrimary} mt-8 w-full sm:w-auto`}>
            {status === "sending" ? <><Loader2 className="h-4 w-4 animate-spin" /> Submitting…</> : "Submit enquiry"}
          </button>
        </form>
      </div>
    </section>
  );
}

function L({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-semibold">{label}</span>
      {children}
    </label>
  );
}
