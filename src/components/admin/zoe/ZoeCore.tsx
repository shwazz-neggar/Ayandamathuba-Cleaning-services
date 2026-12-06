/**
 * Z.O.E's neural core. Its look follows the real system state passed in (see deriveCoreState):
 * breathing when idle, pulsing while the microphone listens, fast counter-rotating rings while
 * she thinks, energy waves while tools run on the server, a beat while she speaks, a green
 * confirmation and a red shake on failure. With reduced motion the colour and label still change.
 */
import type { CSSProperties } from "react";
import { CORE_COPY, type CoreState } from "@/lib/outreach/zoe";
import { cn } from "@/lib/utils";

const LOOK: Record<
  CoreState,
  { color: string; orb: string; orbAnim: string; rings: [string, string, string]; waves: boolean }
> = {
  idle: {
    color: "#38BDF8",
    orb: "radial-gradient(circle at 35% 30%, #DCF1FF, #3B82F6 45%, #0B2A6E)",
    orbAnim: "zoe-breathe 4.5s ease-in-out infinite",
    rings: [
      "zoe-spin 60s linear infinite",
      "zoe-spin-rev 40s linear infinite",
      "zoe-spin 80s linear infinite",
    ],
    waves: false,
  },
  listening: {
    color: "#5CE1FF",
    orb: "radial-gradient(circle at 35% 30%, #E2FAFF, #38BDF8 45%, #0B3A6E)",
    orbAnim: "zoe-listen 1.1s ease-out infinite",
    rings: [
      "zoe-spin 24s linear infinite",
      "zoe-spin-rev 16s linear infinite",
      "zoe-spin 30s linear infinite",
    ],
    waves: false,
  },
  thinking: {
    color: "#8B6CFF",
    orb: "radial-gradient(circle at 35% 30%, #EAE3FF, #7C5CFF 45%, #20125F)",
    orbAnim: "zoe-breathe 1.4s ease-in-out infinite",
    rings: [
      "zoe-spin 5s linear infinite",
      "zoe-spin-rev 1.3s linear infinite",
      "zoe-spin 2.1s linear infinite",
    ],
    waves: false,
  },
  executing: {
    color: "#38BDF8",
    orb: "radial-gradient(circle at 35% 30%, #DCF1FF, #155EEF 45%, #071A52)",
    orbAnim: "zoe-breathe .9s ease-in-out infinite",
    rings: [
      "zoe-spin 3.5s linear infinite",
      "zoe-spin-rev 1.6s linear infinite",
      "zoe-spin 1s linear infinite",
    ],
    waves: true,
  },
  speaking: {
    color: "#7CC4FF",
    orb: "radial-gradient(circle at 35% 30%, #DCF1FF, #3B82F6 45%, #0B2A6E)",
    orbAnim: "zoe-speak .3s ease-in-out infinite alternate",
    rings: [
      "zoe-spin 20s linear infinite",
      "zoe-spin-rev 12s linear infinite",
      "zoe-spin 16s linear infinite",
    ],
    waves: true,
  },
  completed: {
    color: "#34D399",
    orb: "radial-gradient(circle at 35% 30%, #D5FFEE, #34D399 45%, #08463A)",
    orbAnim: "zoe-confirm 1.3s ease-out forwards",
    rings: [
      "zoe-spin 60s linear infinite",
      "zoe-spin-rev 40s linear infinite",
      "zoe-spin 80s linear infinite",
    ],
    waves: false,
  },
  error: {
    color: "#FF7A6B",
    orb: "radial-gradient(circle at 35% 30%, #FFD0C9, #F05A4A 45%, #5A1420)",
    orbAnim: "zoe-shake .45s ease-in-out 2",
    rings: ["none", "none", "none"],
    waves: false,
  },
};

export function coreColor(state: CoreState) {
  return LOOK[state].color;
}

export function ZoeCore({ state, className }: { state: CoreState; className?: string }) {
  const l = LOOK[state];
  const ring = (anim: string): CSSProperties => ({ animation: anim, borderColor: l.color });
  return (
    <div
      role="img"
      aria-label={`Z.O.E core: ${CORE_COPY[state].label}`}
      className={cn("relative flex aspect-square items-center justify-center", className)}
      style={{ ["--zoe-glow" as string]: `${l.color}99` }}
    >
      <div
        aria-hidden
        className="absolute inset-0 rounded-full border border-dashed opacity-70 transition-colors duration-700"
        style={ring(l.rings[0])}
      />
      <div
        aria-hidden
        className="absolute inset-[9%] rounded-full border-2 border-transparent transition-colors duration-700"
        style={{
          animation: l.rings[1],
          borderTopColor: l.color,
          borderBottomColor: "rgb(124 92 255 / .75)",
        }}
      />
      <div
        aria-hidden
        className="absolute inset-[18%] rounded-full border border-white/10 transition-colors duration-700"
        style={{ animation: l.rings[2], borderLeftColor: l.color }}
      />
      {l.waves &&
        [0, 0.55, 1.1].map((d) => (
          <div
            key={d}
            aria-hidden
            className="absolute inset-[14%] rounded-full border-2"
            style={{
              borderColor: l.color,
              animation: `zoe-wave 1.65s ease-out ${d}s infinite`,
            }}
          />
        ))}
      <div
        aria-hidden
        className="relative flex h-[44%] w-[44%] items-center justify-center rounded-full transition-[background] duration-700"
        style={{
          background: l.orb,
          boxShadow: `0 0 60px ${l.color}, inset 0 0 30px rgb(255 255 255 / .25)`,
          animation: l.orbAnim,
        }}
      >
        <span className="font-display text-lg font-bold tracking-[0.3em] text-white/90 sm:text-xl">
          ZOE
        </span>
      </div>
    </div>
  );
}

/** Small animated bars shown beside the microphone while it listens. */
export function ListeningBars() {
  return (
    <span aria-hidden className="flex h-5 items-end gap-0.5">
      {[0, 0.15, 0.3, 0.45].map((d) => (
        <span
          key={d}
          className="w-1 origin-bottom rounded-full bg-[#5CE1FF]"
          style={{ height: "100%", animation: `zoe-bar .8s ease-in-out ${d}s infinite` }}
        />
      ))}
    </span>
  );
}
