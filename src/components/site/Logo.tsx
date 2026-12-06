import { useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { cn } from "@/lib/utils";

/** How far (in emblem units) the W can be dragged from the centre of the C. */
const DRAG_LIMIT = 5;

/**
 * WisdomCorp emblem: a C-arc enclosing a W with a "spark of knowledge" dot.
 * When animated, the C and the W move against each other: the arc swings
 * around the centre while the W (with its dot) glides inside it. The W can
 * also be dragged around inside the C; it springs back when let go.
 */
export function Emblem({ className, animated = true }: { className?: string; animated?: boolean }) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; scale: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  function onPointerDown(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    drag.current = { x: e.clientX, y: e.clientY, scale: 64 / rect.width, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  }

  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d) return;
    let x = (e.clientX - d.x) * d.scale;
    let y = (e.clientY - d.y) * d.scale;
    const dist = Math.hypot(x, y);
    if (dist > 0.5) d.moved = true;
    if (dist > DRAG_LIMIT) {
      x = (x / dist) * DRAG_LIMIT;
      y = (y / dist) * DRAG_LIMIT;
    }
    setOffset({ x, y });
  }

  function endDrag() {
    if (!drag.current) return;
    suppressClick.current = drag.current.moved;
    drag.current = null;
    setDragging(false);
    setOffset({ x: 0, y: 0 });
  }

  function onClickCapture(e: MouseEvent<SVGSVGElement>) {
    // A drag inside a link (e.g. the header logo) should not navigate.
    if (suppressClick.current) {
      suppressClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }

  return (
    <svg
      viewBox="0 0 64 64"
      className={cn("h-9 w-9 cursor-grab touch-none select-none", animated && "emblem-animated", dragging && "emblem-dragging cursor-grabbing", className)}
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClickCapture={onClickCapture}
      // Stop the surrounding link from starting a native drag, which would cancel ours.
      onMouseDown={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <rect width="64" height="64" rx="15" className="fill-primary" />
      <g className="emblem-c">
        <path d="M45 18.5A19 19 0 1 0 45 45.5" fill="none" className="stroke-primary-foreground" strokeWidth="5" strokeLinecap="butt" />
      </g>
      <g
        style={{
          transform: `translate(${offset.x}px, ${offset.y}px)`,
          transition: dragging ? "none" : "transform 0.45s cubic-bezier(.3,1.6,.5,1)",
        }}
      >
        <g className="emblem-w">
          <path d="M22.5 27 L27.5 41.5 L32 32 L36.5 41.5 L41.5 27" fill="none" className="stroke-primary-foreground" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="32" cy="22.5" r="2.4" className="fill-electric emblem-dot" />
        </g>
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
