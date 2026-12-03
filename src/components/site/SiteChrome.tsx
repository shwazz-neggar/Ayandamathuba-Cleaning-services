import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Logo } from "./Logo";
import { btnPrimary, container } from "./ui";

const NAV = [
  { to: "/services", label: "Services" },
  { to: "/portfolio", label: "Work" },
  { to: "/pricing", label: "Pricing" },
  { to: "/process", label: "Process" },
] as const;

export function Header() {
  const [open, setOpen] = useState(false);
  return (
    <header className="no-print sticky top-0 z-50 border-b border-navy-foreground/10 bg-navy/85 backdrop-blur-xl">
      <div className={`${container} flex h-[72px] items-center justify-between`}>
        <Link to="/" aria-label="WisdomCorp home" onClick={() => setOpen(false)}>
          <Logo tone="light" />
        </Link>
        <nav className="hidden items-center gap-9 md:flex">
          {NAV.map((n) => (
            <Link key={n.to} to={n.to} className="text-sm font-medium text-navy-foreground/70 transition-colors hover:text-navy-foreground" activeProps={{ className: "!text-electric" }}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="hidden md:block">
          <Link to="/start" search={{}} className={`${btnPrimary} !px-5 !py-2.5`}>Start Your Project</Link>
        </div>
        <button className="rounded-lg p-2 text-navy-foreground md:hidden" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>
      {open && (
        <div className="border-t border-navy-foreground/10 bg-navy md:hidden">
          <nav className={`${container} flex flex-col gap-1 py-5`}>
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} onClick={() => setOpen(false)} className="rounded-lg px-2 py-3 font-display text-lg text-navy-foreground">
                {n.label}
              </Link>
            ))}
            <Link to="/start" search={{}} onClick={() => setOpen(false)} className={`${btnPrimary} mt-3`}>Start Your Project</Link>
          </nav>
        </div>
      )}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="no-print bg-navy text-navy-foreground">
      <div className={`${container} grid gap-12 py-16 md:grid-cols-[1.5fr_1fr_1fr_1fr]`}>
        <div>
          <Logo tone="light" />
          <p className="mt-5 max-w-xs text-sm leading-relaxed text-navy-foreground/60">
            A South African web development agency building considered, responsive websites for ambitious businesses.
          </p>
          <a href="mailto:Wisdommab12@gmail.com" className="mt-4 inline-block text-sm text-navy-foreground/80 underline-offset-4 hover:underline">
            Wisdommab12@gmail.com
          </a>
        </div>
        <FooterCol title="Studio" links={[["/services", "Services"], ["/portfolio", "Work"], ["/pricing", "Pricing"], ["/process", "Process"]]} />
        <FooterCol title="Start" links={[["/start", "Project enquiry"], ["/data-request", "Personal information requests"]]} />
        <FooterCol title="Legal" links={[["/privacy", "Privacy notice"], ["/terms", "Website terms"]]} />
      </div>
      <div className="border-t border-navy-foreground/10">
        <div className={`${container} flex flex-col gap-2 py-6 text-xs text-navy-foreground/50 sm:flex-row sm:justify-between`}>
          <span>© {new Date().getFullYear()} WisdomCorp. All rights reserved.</span>
          <span>Made in South Africa.</span>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <p className="eyebrow text-electric">{title}</p>
      <ul className="mt-5 space-y-3">
        {links.map(([to, label]) => (
          <li key={to}>
            <Link to={to} className="text-sm text-navy-foreground/70 transition-colors hover:text-navy-foreground">{label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PageHero({ eyebrow, title, intro }: { eyebrow: string; title: React.ReactNode; intro?: string }) {
  return (
    <section className="relative overflow-hidden bg-hero text-navy-foreground">
      <div className="grid-lines absolute inset-0" aria-hidden />
      <div className={`${container} relative py-20 sm:py-28`}>
        <p className="eyebrow animate-rise text-electric">{eyebrow}</p>
        <h1 className="animate-rise mt-5 max-w-4xl text-4xl font-semibold leading-[1.05] sm:text-6xl">{title}</h1>
        {intro && <p className="animate-rise mt-6 max-w-2xl text-lg leading-relaxed text-navy-foreground/70">{intro}</p>}
      </div>
    </section>
  );
}
