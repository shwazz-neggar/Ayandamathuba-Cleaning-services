import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, FileSignature } from "lucide-react";
import { PageHero } from "@/components/site/SiteChrome";
import { btnPrimary, container } from "@/components/site/ui";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Pricing — WisdomCorp" },
      { name: "description", content: "Request a personalised quotation in South African rand for your website project." },
      { property: "og:title", content: "Pricing — WisdomCorp" },
      { property: "og:description", content: "Every project is different. Request a personalised quotation." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PricingPage,
});

function PricingPage() {
  return (
    <>
      <PageHero eyebrow="Pricing · ZAR" title="Transparent pricing, tailored to your project." />
      <section className="bg-background py-20 sm:py-28">
        <div className={`${container} max-w-3xl text-center`}>
          <h2 className="text-3xl font-semibold sm:text-4xl">Every project is different. Request a personalised quotation.</h2>
          <p className="mt-5 text-lg text-muted-foreground">
            Tell us what you need and we'll prepare an itemised quotation in South African rand.
          </p>
          <Link to="/start" search={{}} className={`${btnPrimary} mt-10`}>Request a quotation <ArrowRight className="h-4 w-4" /></Link>
          <div className="mt-16 flex items-start gap-4 rounded-2xl bg-surface p-6 text-left">
            <FileSignature className="h-6 w-6 shrink-0 text-primary" />
            <p className="text-sm leading-relaxed text-muted-foreground">
              The final scope, price, payment schedule and delivery timeline are always confirmed in your written project agreement, which you review and sign before any work begins.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
