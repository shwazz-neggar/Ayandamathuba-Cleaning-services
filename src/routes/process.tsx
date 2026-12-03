import { createFileRoute } from "@tanstack/react-router";
import { PROCESS } from "@/lib/content";
import { PageHero } from "@/components/site/SiteChrome";
import { container } from "@/components/site/ui";
import { FinalCta } from "@/components/site/FinalCta";

export const Route = createFileRoute("/process")({
  head: () => ({
    meta: [
      { title: "Our Process — WisdomCorp" },
      { name: "description", content: "How a WisdomCorp website project works: enquiry, proposal, signed agreement, build, review and delivery." },
      { property: "og:title", content: "How We Work — WisdomCorp" },
      { property: "og:description", content: "Six clear steps from your first message to final delivery." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ProcessPage,
});

function ProcessPage() {
  return (
    <>
      <PageHero eyebrow="Process" title="Six clear steps. No surprises." intro="Every project follows the same transparent path, with a written agreement before any work begins." />
      <section className="bg-background py-20 sm:py-28">
        <ol className={`${container} max-w-3xl`}>
          {PROCESS.map((s, i) => (
            <li key={s.title} className="grid grid-cols-[56px_1fr] gap-6 border-l border-border pb-14 pl-0 last:pb-0">
              <span className="-ml-[19px] grid h-10 w-10 place-items-center rounded-full bg-primary font-display text-sm font-semibold text-primary-foreground">{i + 1}</span>
              <div className="-ml-4">
                <h2 className="text-2xl font-semibold">{s.title}</h2>
                <p className="mt-2 text-muted-foreground">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <FinalCta />
    </>
  );
}
