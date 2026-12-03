import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Check } from "lucide-react";
import { SERVICES, PORTFOLIO } from "@/lib/content";
import { PageHero } from "@/components/site/SiteChrome";
import { ProjectMockup } from "@/components/site/Mockup";
import { btnPrimary, container } from "@/components/site/ui";

export const Route = createFileRoute("/services")({
  head: () => ({
    meta: [
      { title: "Services — WisdomCorp Web Development" },
      { name: "description", content: "Business websites, redesigns, landing pages, portfolio sites, small business websites and maintenance by WisdomCorp." },
      { property: "og:title", content: "Web Development Services — WisdomCorp" },
      { property: "og:description", content: "Six focused services to design, build and care for your website." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ServicesPage,
});

function ServicesPage() {
  return (
    <>
      <PageHero eyebrow="Services" title="Websites designed with purpose, built with care." intro="Choose the service that fits where your business is today. Every project is scoped and confirmed in writing before work begins." />
      <div className="bg-background">
        {SERVICES.map((s, i) => (
          <section key={s.slug} id={s.slug} className="scroll-mt-24 border-b border-border py-20 sm:py-28">
            <div className={`${container} grid items-center gap-14 lg:grid-cols-2`}>
              <div className={i % 2 ? "lg:order-2" : ""}>
                <span className="font-display text-sm text-primary">0{i + 1}</span>
                <h2 className="mt-3 text-3xl font-semibold sm:text-4xl">{s.title}</h2>
                <p className="mt-5 text-lg leading-relaxed text-muted-foreground">{s.description}</p>
                <ul className="mt-8 grid gap-3 sm:grid-cols-2">
                  {s.includes.map((x) => (
                    <li key={x} className="flex gap-3 text-sm"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{x}</li>
                  ))}
                </ul>
                <div className="mt-8 rounded-xl bg-surface p-5 text-sm">
                  <span className="font-semibold">Suitable for: </span>
                  <span className="text-muted-foreground">{s.suitableFor}</span>
                </div>
                <Link to="/start" search={{ service: s.title }} className={`${btnPrimary} mt-8`}>Enquire about this service <ArrowRight className="h-4 w-4" /></Link>
              </div>
              <div className={`pb-6 ${i % 2 ? "lg:order-1" : ""}`}>
                <ProjectMockup p={PORTFOLIO[i % PORTFOLIO.length]!} compact />
              </div>
            </div>
          </section>
        ))}
      </div>
      <section className="bg-surface py-16">
        <p className={`${container} text-center text-sm text-muted-foreground`}>
          We focus on quality design and development. We don't promise specific sales, search rankings or traffic — those depend on many factors beyond the website itself.
        </p>
      </section>
    </>
  );
}
