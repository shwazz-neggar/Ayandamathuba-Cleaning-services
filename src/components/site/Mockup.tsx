import { cn } from "@/lib/utils";
import type { PortfolioProject } from "@/lib/content";

/** Code-drawn desktop + mobile preview of a concept project (no stock images). */
export function ProjectMockup({ p, compact }: { p: PortfolioProject; compact?: boolean }) {
  const [a, b] = p.palette;
  if (p.image) {
    return (
      <figure className="overflow-hidden rounded-lg border border-border bg-surface shadow-card">
        <div className="flex items-center gap-2 border-b border-border bg-background px-4 py-3 text-xs text-muted-foreground">
          <span className="h-2 w-2 rounded-full bg-primary" aria-hidden />
          <span className="min-w-0 truncate">{p.name}</span>
          <span className="ml-auto shrink-0 text-primary">{p.status}</span>
        </div>
        <div className="aspect-[16/10] overflow-hidden">
          <img src={p.image} alt={p.imageAlt ?? p.name} className="h-full w-full object-cover object-top" loading="lazy" width={960} height={600} />
        </div>
        <figcaption className="border-t border-border px-4 py-3 text-xs text-muted-foreground">{p.previewLabel}</figcaption>
      </figure>
    );
  }
  return (
    <div className="relative">
      <div className="overflow-hidden rounded-xl border border-border bg-background shadow-card">
        <div className="flex items-center gap-1.5 border-b border-border bg-surface px-3 py-2">
          <span className="h-2 w-2 rounded-full bg-border" />
          <span className="h-2 w-2 rounded-full bg-border" />
          <span className="h-2 w-2 rounded-full bg-border" />
          <span className="ml-3 h-3 flex-1 rounded-full bg-muted" />
        </div>
        <div className={cn("relative p-5 sm:p-7", a, compact ? "aspect-[16/10]" : "aspect-[16/9]")}>
          <div className="flex items-center justify-between">
            <span className={cn("h-2.5 w-16 rounded-full", b)} />
            <div className="flex gap-2">
              <span className="h-1.5 w-8 rounded-full bg-background/40" />
              <span className="h-1.5 w-8 rounded-full bg-background/40" />
              <span className="h-1.5 w-8 rounded-full bg-background/40" />
            </div>
          </div>
          <p className={cn("mt-6 max-w-[70%] font-display text-lg font-semibold leading-tight sm:text-2xl", a === "bg-surface" ? "text-navy" : "text-navy-foreground")}>
            {p.headline}
          </p>
          <span className={cn("mt-4 inline-block h-6 w-24 rounded-full", b)} />
          <div className="absolute inset-x-5 bottom-5 grid grid-cols-3 gap-2 sm:inset-x-7">
            <span className="h-10 rounded-md bg-background/15" />
            <span className="h-10 rounded-md bg-background/15" />
            <span className="h-10 rounded-md bg-background/15" />
          </div>
        </div>
      </div>
      <div className={cn("absolute -bottom-5 right-4 w-[22%] min-w-16 overflow-hidden rounded-[14px] border-4 border-foreground shadow-card", a)}>
        <div className="aspect-[9/18] p-2">
          <span className={cn("block h-1.5 w-6 rounded-full", b)} />
          <span className="mt-3 block h-2 w-full rounded-full bg-background/40" />
          <span className="mt-1.5 block h-2 w-3/4 rounded-full bg-background/40" />
          <span className={cn("mt-3 block h-3 w-10 rounded-full", b)} />
          <span className="mt-3 block h-8 rounded bg-background/15" />
          <span className="mt-1.5 block h-8 rounded bg-background/15" />
        </div>
      </div>
    </div>
  );
}
