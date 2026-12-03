import { container } from "./ui";

export function Prose({ sections }: { sections: { h: string; p: string[] }[] }) {
  return (
    <section className="bg-background py-16 sm:py-24">
      <div className={`${container} max-w-3xl space-y-12`}>
        {sections.map((s) => (
          <div key={s.h}>
            <h2 className="text-2xl font-semibold">{s.h}</h2>
            {s.p.map((t, i) => <p key={i} className="mt-4 leading-relaxed text-muted-foreground">{t}</p>)}
          </div>
        ))}
      </div>
    </section>
  );
}
