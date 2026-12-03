import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PORTFOLIO } from "@/lib/content";
import { PageHero } from "@/components/site/SiteChrome";
import { ProjectMockup } from "@/components/site/Mockup";
import { btnPrimary, container } from "@/components/site/ui";

export const Route = createFileRoute("/portfolio")({
  head: () => ({
    meta: [
      { title: "Portfolio — WisdomCorp" },
      { name: "description", content: "Explore WisdomCorp's previous website work, including SNT Bespoke Furniture and the independent Kilimanjaro Herb concept." },
      { property: "og:title", content: "Our Work — WisdomCorp Portfolio" },
      { property: "og:description", content: "Live website work and clearly labelled independent concepts from WisdomCorp." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PortfolioPage,
});

function PortfolioPage() {
  return (
    <>
      <PageHero eyebrow="Portfolio" title="Our work. Your next possibility." intro="Explore our previous website work and independent concepts. Live websites and demonstration projects are clearly labelled, so you know exactly what you’re viewing." />
      <section className="bg-background py-20 sm:py-28">
        <div className={`${container} space-y-20`}>
          {PORTFOLIO.map((p, i) => (
            <article key={p.slug} className="grid items-center gap-12 lg:grid-cols-[1.3fr_1fr]">
              <div className={`pb-6 ${i % 2 ? "lg:order-2" : ""}`}><ProjectMockup p={p} /></div>
              <div>
                <span className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">{p.status}</span>
                <h2 className="mt-5 text-3xl font-semibold">{p.name}</h2>
                <p className="mt-1 text-sm text-primary">{p.industry}</p>
                <p className="mt-5 leading-relaxed text-muted-foreground">{p.description}</p>
                <dl className="mt-8 grid grid-cols-2 gap-6 border-t border-border pt-6 text-sm">
                  <div><dt className="eyebrow text-muted-foreground">Services</dt><dd className="mt-2">{p.services.join(", ")}</dd></div>
                  <div><dt className="eyebrow text-muted-foreground">Technology</dt><dd className="mt-2">{p.tech.join(", ")}</dd></div>
                </dl>
                {p.externalUrl && (
                  <Button asChild variant="outline" className="mt-7">
                    <a href={p.externalUrl} target="_blank" rel="noopener noreferrer">{p.externalLabel} <ArrowUpRight aria-hidden /></a>
                  </Button>
                )}
              </div>
            </article>
          ))}
        </div>
        <div className={`${container} mt-28 text-center`}>
          <h2 className="text-3xl font-semibold">Want something like this for your business?</h2>
          <Button asChild className={`${btnPrimary} mt-8`}><Link to="/start" search={{}}>Start Your Project <ArrowRight className="h-4 w-4" /></Link></Button>
        </div>
      </section>
    </>
  );
}
