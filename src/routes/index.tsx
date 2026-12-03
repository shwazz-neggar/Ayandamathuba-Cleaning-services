import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, Layers, MonitorSmartphone, Wrench } from "lucide-react";
import { SERVICES, PORTFOLIO, PROCESS } from "@/lib/content";
import { btnGhostLight, btnPrimary, container } from "@/components/site/ui";
import { ProjectMockup } from "@/components/site/Mockup";
import { Emblem } from "@/components/site/Logo";
import { FinalCta } from "@/components/site/FinalCta";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "WisdomCorp — Your Vision. Engineered for the Digital World." },
      { name: "description", content: "South African web development agency designing and building premium, responsive websites for growing businesses." },
      { property: "og:title", content: "WisdomCorp — Premium Web Development, South Africa" },
      { property: "og:description", content: "We build powerful digital experiences that help businesses establish their online presence and grow with confidence." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({ "@context": "https://schema.org", "@type": "ProfessionalService", name: "WisdomCorp", areaServed: "ZA", description: "Web development and digital solutions agency." }),
      },
    ],
  }),
  component: Home,
});

function Home() {
  return (
    <>
      <Hero />
      <Trust />
      <ServicesPreview />
      <WorkPreview />
      <Process />
      <FinalCta />
    </>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden bg-hero text-navy-foreground">
      <div className="grid-lines absolute inset-0" aria-hidden />
      <div className={`${container} relative grid items-center gap-14 py-20 sm:py-28 lg:grid-cols-[1.15fr_1fr] lg:py-32`}>
        <div>
          <p className="eyebrow animate-rise text-electric">Web development · South Africa</p>
          <h1 className="animate-rise mt-6 text-[2.6rem] font-semibold leading-[1.02] sm:text-6xl lg:text-7xl">
            Your Vision.<br />
            <span className="text-gradient">Engineered for the Digital World.</span>
          </h1>
          <p className="animate-rise mt-7 max-w-xl text-lg leading-relaxed text-navy-foreground/70">
            We build powerful digital experiences that help businesses establish their online presence, connect with customers and grow with confidence.
          </p>
          <div className="animate-rise mt-10 flex flex-col gap-3 sm:flex-row">
            <Link to="/start" search={{}} className={btnPrimary}>Start Your Project <ArrowRight className="h-4 w-4" /></Link>
            <Link to="/portfolio" className={btnGhostLight}>Explore Our Work</Link>
          </div>
        </div>
        <HeroVisual />
      </div>
    </section>
  );
}

function HeroVisual() {
  return (
    <div className="relative mx-auto w-full max-w-lg animate-rise" aria-hidden>
      <div className="absolute -inset-10 rounded-full bg-primary/25 blur-3xl" />
      <div className="relative animate-drift rounded-2xl border border-navy-foreground/10 bg-navy-soft/70 p-4 shadow-glow backdrop-blur">
        <div className="flex items-center gap-1.5 pb-3">
          <span className="h-2 w-2 rounded-full bg-navy-foreground/20" />
          <span className="h-2 w-2 rounded-full bg-navy-foreground/20" />
          <span className="h-2 w-2 rounded-full bg-navy-foreground/20" />
          <span className="ml-3 h-3 flex-1 rounded-full bg-navy-foreground/10" />
        </div>
        <div className="rounded-xl bg-navy p-6">
          <Emblem className="h-10 w-10" />
          <div className="mt-6 h-4 w-3/4 rounded-full bg-navy-foreground/80" />
          <div className="mt-2.5 h-4 w-1/2 rounded-full bg-electric/80" />
          <div className="mt-5 h-2 w-full rounded-full bg-navy-foreground/15" />
          <div className="mt-2 h-2 w-5/6 rounded-full bg-navy-foreground/15" />
          <div className="mt-6 flex gap-2">
            <span className="h-8 w-28 rounded-full bg-primary" />
            <span className="h-8 w-24 rounded-full border border-navy-foreground/20" />
          </div>
          <div className="mt-8 grid grid-cols-3 gap-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="rounded-lg border border-navy-foreground/10 p-3">
                <span className="block h-5 w-5 rounded bg-primary/70" />
                <span className="mt-3 block h-1.5 w-full rounded-full bg-navy-foreground/20" />
                <span className="mt-1.5 block h-1.5 w-2/3 rounded-full bg-navy-foreground/20" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="absolute -bottom-8 -left-6 w-28 rounded-2xl border border-navy-foreground/10 bg-navy-soft p-2.5 shadow-glow sm:w-32">
        <div className="rounded-xl bg-navy p-3">
          <span className="block h-2 w-8 rounded-full bg-electric" />
          <span className="mt-3 block h-2 w-full rounded-full bg-navy-foreground/70" />
          <span className="mt-1.5 block h-2 w-3/4 rounded-full bg-navy-foreground/30" />
          <span className="mt-4 block h-5 w-14 rounded-full bg-primary" />
          <span className="mt-4 block h-10 rounded-md bg-navy-foreground/10" />
        </div>
      </div>
    </div>
  );
}

function Trust() {
  const pillars = [
    { icon: Layers, title: "Professional design", text: "Considered layouts and typography that present your business with clarity and credibility." },
    { icon: MonitorSmartphone, title: "Responsive development", text: "Built mobile-first and tested across Android, iPhone, tablet and desktop screens." },
    { icon: Wrench, title: "Practical solutions", text: "Enquiry forms, WhatsApp contact and tools that support how your business actually works." },
  ];
  return (
    <section className="bg-background py-16 sm:py-24">
      <div className={`${container} grid gap-14 lg:grid-cols-[1fr_1.4fr]`}>
        <div>
          <p className="eyebrow text-primary">Our approach</p>
          <h2 className="mt-4 text-4xl font-semibold leading-tight sm:text-5xl">Built Around Your Business.</h2>
          <p className="mt-6 text-lg leading-relaxed text-muted-foreground">
            Every website starts with understanding what you do, who you serve and what you need your website to achieve. Then we design and build around that — no templates dropped onto your brand.
          </p>
        </div>
        <div className="grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-3">
          {pillars.map((p) => (
            <div key={p.title} className="bg-background p-7">
              <p.icon className="h-6 w-6 text-primary" strokeWidth={1.6} />
              <h3 className="mt-8 text-lg font-semibold">{p.title}</h3>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{p.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function ServicesPreview() {
  return (
    <section className="bg-surface py-24 sm:py-32">
      <div className={container}>
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <p className="eyebrow text-primary">Services</p>
            <h2 className="mt-4 max-w-xl text-4xl font-semibold leading-tight sm:text-5xl">What we build.</h2>
          </div>
          <Link to="/services" className="inline-flex items-center gap-2 text-sm font-semibold text-primary">All services <ArrowRight className="h-4 w-4" /></Link>
        </div>
        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {SERVICES.map((s, i) => (
            <Link key={s.slug} to="/services" hash={s.slug} className="group relative overflow-hidden rounded-2xl border border-border bg-background p-8 shadow-card transition-all duration-300 hover:-translate-y-1 hover:border-primary/40">
              <span className="font-display text-sm text-muted-foreground">0{i + 1}</span>
              <h3 className="mt-10 text-xl font-semibold">{s.title}</h3>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{s.short}</p>
              <ArrowUpRight className="absolute right-7 top-7 h-5 w-5 text-muted-foreground transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
              <span className="absolute inset-x-0 bottom-0 h-0.5 origin-left scale-x-0 bg-brand-gradient transition-transform duration-500 group-hover:scale-x-100" />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function WorkPreview() {
  return (
    <section className="bg-background py-24 sm:py-32">
      <div className={container}>
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <p className="eyebrow text-primary">Selected work</p>
            <h2 className="mt-4 text-4xl font-semibold leading-tight sm:text-5xl">Built for real businesses.</h2>
            <p className="mt-4 max-w-lg text-muted-foreground">From handcrafted furniture to a local business concept — distinct websites, built around the people behind them.</p>
          </div>
          <Link to="/portfolio" className="inline-flex items-center gap-2 text-sm font-semibold text-primary">View portfolio <ArrowRight className="h-4 w-4" /></Link>
        </div>
        <div className="mt-14 grid gap-x-8 gap-y-16 md:grid-cols-2">
          {PORTFOLIO.slice(0, 2).map((p) => (
            <Link key={p.slug} to="/portfolio" className="group block">
              <div className="transition-transform duration-500 group-hover:-translate-y-1"><ProjectMockup p={p} /></div>
              <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-xl font-semibold">{p.name}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{p.industry}</p>
                </div>
                <span className="shrink-0 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">{p.status}</span>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function Process() {
  return (
    <section className="relative overflow-hidden bg-navy py-24 text-navy-foreground sm:py-32">
      <div className="grid-lines absolute inset-0 opacity-60" aria-hidden />
      <div className={`${container} relative`}>
        <p className="eyebrow text-electric">How it works</p>
        <h2 className="mt-4 max-w-2xl text-4xl font-semibold leading-tight sm:text-5xl">A clear process, from first message to launch.</h2>
        <ol className="mt-16 grid gap-px overflow-hidden rounded-2xl border border-navy-foreground/10 bg-navy-foreground/10 sm:grid-cols-2 lg:grid-cols-3">
          {PROCESS.map((s, i) => (
            <li key={s.title} className="bg-navy p-8">
              <span className="font-display text-4xl font-semibold text-electric/80">{String(i + 1).padStart(2, "0")}</span>
              <h3 className="mt-6 text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-navy-foreground/60">{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

