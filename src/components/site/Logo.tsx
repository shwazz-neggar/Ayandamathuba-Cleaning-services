import { cn } from "@/lib/utils";

/**
 * WisdomCorp emblem: a C-arc enclosing a W with a "spark of knowledge" dot.
 * When animated, the C and the W move against each other: the arc swings
 * around the centre while the W (with its dot) glides inside it.
 */
export function Emblem({ className, animated = true }: { className?: string; animated?: boolean }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("h-9 w-9", animated && "emblem-animated", className)} aria-hidden="true">
      <rect width="64" height="64" rx="15" className="fill-primary" />
      <g className="emblem-c">
        <path d="M45 18.5A19 19 0 1 0 45 45.5" fill="none" className="stroke-primary-foreground" strokeWidth="5" strokeLinecap="butt" />
      </g>
      <g className="emblem-w">
        <path d="M22.5 27 L27.5 41.5 L32 32 L36.5 41.5 L41.5 27" fill="none" className="stroke-primary-foreground" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="32" cy="22.5" r="2.4" className="fill-electric emblem-dot" />
      </g>
    </svg>
  );
}

export function Logo({ className, tone = "dark" }: { className?: string; tone?: "dark" | "light" }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <Emblem />
      <span className="leading-none">
        <span className={cn("block font-display text-[15px] font-bold tracking-[0.18em]", tone === "light" ? "text-navy-foreground" : "text-foreground")}>
          WISDOMCORP
        </span>
        <span className={cn("mt-1 block text-[9px] font-semibold tracking-[0.32em]", tone === "light" ? "text-electric" : "text-primary")}>
          KNOWLEDGE · POWER
        </span>
      </span>
    </span>
  );
}
