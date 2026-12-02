"use client";

import { useRef, useState, type FocusEvent, type MouseEvent, type ReactNode } from "react";
import { cx } from "./ui";

/**
 * Shared chart pieces: variant colours, a swatch and a hover/focus tooltip.
 * Plain HTML/CSS (no chart library), so the charts are light, crisp at any
 * width and readable by screen readers.
 */

/**
 * Colour for a variant: fixed by its position in the test, so filters never
 * repaint it. Only 8 colours stay distinguishable (incl. colour-blind), so
 * a 9th+ variant is grey rather than a repeated colour; every mark also
 * carries the variant's name as text.
 */
export function variantColor(allVariants: string[], variant: string): string {
  const i = Math.max(0, allVariants.indexOf(variant));
  return i < 8 ? `var(--series-${i + 1})` : "#8a958f"; // the neutral token
}

export function Swatch({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden="true" className={cx("inline-block h-2.5 w-2.5 shrink-0 rounded-sm", className)} style={{ background: color }} />;
}

/* ------------------------------------------------------------------ */
/* Tooltip                                                             */
/* ------------------------------------------------------------------ */

interface Tip {
  x: number;
  y: number;
  /** Near the top of the chart the tooltip opens below the pointer, so a scrolling panel never clips it. */
  below: boolean;
  content: ReactNode;
}

/**
 * Hover (mouse) and focus (keyboard) tooltip for chart marks. Spread
 * `bind(content)` on a mark and render `tooltip` inside the `ref` container.
 */
export function useTooltip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  function place(clientX: number, clientY: number, content: ReactNode) {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    // Keep the tooltip inside the chart horizontally.
    const x = Math.min(Math.max(clientX - box.left, 96), Math.max(96, box.width - 96));
    // Measure room from the top of the visible (scrolling) panel, not the chart's own top.
    const visibleTop = ref.current?.closest("[data-chart-scroll]")?.getBoundingClientRect().top ?? box.top;
    setTip({ x, y: clientY - box.top, below: clientY - Math.max(visibleTop, 0) < 110, content });
  }

  const bind = (content: ReactNode) => ({
    onMouseMove: (e: MouseEvent) => place(e.clientX, e.clientY, content),
    onMouseLeave: () => setTip(null),
    onFocus: (e: FocusEvent<HTMLElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      place(r.left + r.width / 2, r.top, content);
    },
    onBlur: () => setTip(null),
  });

  const tooltip = tip && (
    <div
      role="tooltip"
      className={cx(
        "pointer-events-none absolute z-20 w-max max-w-[16rem] -translate-x-1/2 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink shadow-[0_8px_24px_rgba(20,48,42,0.14)]",
        tip.below ? "translate-y-5" : "-translate-y-[calc(100%+10px)]",
      )}
      style={{ left: tip.x, top: tip.y }}
    >
      {tip.content}
    </div>
  );

  return { ref, bind, tooltip };
}

/** Tooltip body: a title line and label/value rows. */
export function TipBody({ title, color, rows }: { title: string; color?: string; rows: Array<[string, string]> }) {
  return (
    <>
      <p className="flex items-center gap-1.5 font-semibold">
        {color && <Swatch color={color} />}
        {title}
      </p>
      <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
