"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ChartPoint, MarketGroup, TimePoint } from "@/lib/chart-data";
import { formatValue } from "@/lib/format";
import type { VariantStyle } from "@/lib/variant-colors";
import { cx, Segmented } from "./ui";

/**
 * Conversion rate per variant, drawn in plain SVG (no chart library, so it
 * adds nothing to the page's load). Two views:
 * - By market: grouped bars, one bar per variant. Works with any data.
 * - Over time: the running conversion rate per variant, when the data has
 *   more than one reporting period.
 */

type View = "time" | "market";

interface Props {
  variants: string[];
  baseline: string;
  styles: Record<string, VariantStyle>;
  byMarket: MarketGroup[];
  overTime: TimePoint[];
}

const HEIGHT = 260;
const M = { top: 16, right: 12, bottom: 30, left: 48 };
const count = new Intl.NumberFormat("en-US");
const pct = (x: number) => formatValue(x, "rate");
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function ConversionChart({ variants, baseline, styles, byMarket, overTime }: Props) {
  const canTime = overTime.length > 1;
  const [view, setView] = useState<View>("time");
  const shown: View = canTime ? view : "market";
  const [ref, width] = useWidth();

  return (
    <figure className="flex h-full min-w-0 flex-col rounded-xl border border-line p-4 sm:p-5" aria-labelledby="chart-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 id="chart-title" className="text-sm font-semibold text-ink">
            Conversion rate {shown === "time" ? "over time" : "by market"}
          </h4>
          <p className="mt-0.5 text-xs text-muted">
            {shown === "time"
              ? "Running total from the first day. Lines settle as more visitors come in."
              : "Purchases ÷ sessions for each variant. Hover a bar for the numbers."}
          </p>
        </div>
        {canTime && (
          <Segmented
            label="Chart view"
            value={view}
            onChange={setView}
            options={[
              { value: "time", label: "Over time" },
              { value: "market", label: "By market" },
            ]}
          />
        )}
      </div>

      <Legend variants={variants} baseline={baseline} styles={styles} line={shown === "time"} />

      <div ref={ref} className="relative mt-2 min-h-[260px] flex-1">
        {width > 0 &&
          (shown === "time" ? (
            <LineChart width={width} data={overTime} variants={variants} styles={styles} />
          ) : (
            <BarChart width={width} data={byMarket} variants={variants} styles={styles} />
          ))}
      </div>
      <figcaption className="sr-only">
        {shown === "time"
          ? `Running conversion rate for ${variants.join(", ")} from ${shortDate(overTime[0]?.date ?? "")} to ${shortDate(overTime.at(-1)?.date ?? "")}. The exact figures are in the table below.`
          : byMarket.map((g) => `${g.label}: ${g.points.map((p) => `${p.variant} ${p.rate === null ? "no data" : pct(p.rate)}`).join(", ")}`).join(". ")}
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ */

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** Round numbers for the y axis: 0%, 1%, 2%… or 0.5% steps. */
function niceTicks(min: number, max: number, target = 4): number[] {
  const span = Math.max(max - min, 1e-6);
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Number(t.toFixed(10)));
  return ticks;
}

function tickLabel(t: number, ticks: number[]): string {
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 0.01;
  const digits = step * 100 >= 1 ? 0 : step * 100 >= 0.1 ? 1 : 2;
  return `${(t * 100).toFixed(digits)}%`;
}

function Swatch({ style, line }: { style: VariantStyle; line?: boolean }) {
  if (line)
    return (
      <svg aria-hidden="true" width="18" height="10" className="shrink-0">
        <line x1="1" x2="17" y1="5" y2="5" stroke={style.color} strokeWidth="2.5" strokeLinecap="round" strokeDasharray={style.patterned ? "4 3" : undefined} />
      </svg>
    );
  return <VariantDot style={style} />;
}

/** The small colour key used in the legend and in table headers. */
export function VariantDot({ style, className }: { style: VariantStyle; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx("inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]", className)}
      style={{
        backgroundColor: style.color,
        backgroundImage: style.patterned ? "repeating-linear-gradient(45deg, transparent 0 2px, rgba(255,255,255,.75) 2px 3.5px)" : undefined,
      }}
    />
  );
}

function Legend({ variants, baseline, styles, line }: { variants: string[]; baseline: string; styles: Record<string, VariantStyle>; line: boolean }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink" aria-label="Variants">
      {variants.map((v) => (
        <li key={v} className="inline-flex items-center gap-1.5">
          <Swatch style={styles[v]} line={line} />
          <span>{v}</span>
          {v === baseline && <span className="text-muted">(baseline)</span>}
        </li>
      ))}
    </ul>
  );
}

/** Striped fills for the 8th variant onwards. */
function Patterns({ styles }: { styles: VariantStyle[] }) {
  const colors = [...new Set(styles.filter((s) => s.patterned).map((s) => s.color))];
  return (
    <defs>
      {colors.map((c) => (
        <pattern key={c} id={patternId(c)} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill={c} />
          <rect width="2" height="6" fill="#ffffff" fillOpacity="0.7" />
        </pattern>
      ))}
    </defs>
  );
}
const patternId = (c: string) => `stripe-${c.slice(1)}`;
const fillOf = (s: VariantStyle) => (s.patterned ? `url(#${patternId(s.color)})` : s.color);

function YAxis({ ticks, y, width }: { ticks: number[]; y: (v: number) => number; width: number }) {
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeDasharray={t === ticks[0] ? undefined : "2 3"} />
          <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px] tabular-nums">
            {tickLabel(t, ticks)}
          </text>
        </g>
      ))}
    </g>
  );
}

function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  // Keep the box inside the chart: flip to the left of the point near the right edge.
  const left = x > width - 200;
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 w-max max-w-[15rem] rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink shadow-[0_4px_16px_rgba(20,48,42,0.12)]"
      style={{ left: left ? undefined : x + 12, right: left ? width - x + 12 : undefined, top: Math.max(0, y - 12) }}
    >
      {children}
    </div>
  );
}

function PointLine({ p, style }: { p: ChartPoint; style: VariantStyle }) {
  return (
    <div className="flex items-center gap-2 py-0.5">
      <Swatch style={style} />
      <span className="min-w-0 flex-1 truncate">{p.variant}</span>
      <span className="font-semibold tabular-nums">{p.rate === null ? "—" : pct(p.rate)}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Grouped bars                                                        */
/* ------------------------------------------------------------------ */

function BarChart({ width, data, variants, styles }: { width: number; data: MarketGroup[]; variants: string[]; styles: Record<string, VariantStyle> }) {
  const [hover, setHover] = useState<{ g: number; v: number } | null>(null);
  const rates = data.flatMap((g) => g.points.map((p) => p.rate ?? 0));
  const ticks = niceTicks(0, Math.max(...rates, 0.001) * 1.12);
  const top = ticks.at(-1)!;
  const plotH = HEIGHT - M.top - M.bottom;
  const y = (v: number) => M.top + plotH * (1 - v / top);
  const plotW = width - M.left - M.right;
  const groupW = plotW / Math.max(data.length, 1);
  const gap = 2;
  const barW = Math.max(3, Math.min(32, (groupW * 0.78 - gap * (variants.length - 1)) / variants.length));
  const clusterW = barW * variants.length + gap * (variants.length - 1);
  const barX = (g: number, v: number) => M.left + groupW * g + (groupW - clusterW) / 2 + v * (barW + gap);
  // Values on the bars only when there is room for them.
  const labels = barW >= 30;

  const h = hover && data[hover.g]?.points[hover.v];
  return (
    <>
      <svg width={width} height={HEIGHT} role="img" aria-label="Conversion rate by market, one bar per variant" onMouseLeave={() => setHover(null)}>
        <Patterns styles={variants.map((v) => styles[v])} />
        <YAxis ticks={ticks} y={y} width={width} />
        {data.map((g, gi) => (
          <g key={g.label}>
            {g.total && gi > 0 && (
              <line x1={M.left + groupW * gi} x2={M.left + groupW * gi} y1={M.top} y2={HEIGHT - M.bottom} stroke="var(--color-line-strong)" strokeDasharray="3 3" />
            )}
            {g.points.map((p, vi) => {
              if (p.rate === null) return null;
              const x = barX(gi, vi);
              const yTop = y(p.rate);
              const hgt = Math.max(0, y(0) - yTop);
              const r = Math.min(4, barW / 2, hgt);
              const dim = hover && !(hover.g === gi && hover.v === vi);
              return (
                <g key={p.variant}>
                  <path
                    d={`M${x},${y(0)} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${y(0)} Z`}
                    fill={fillOf(styles[p.variant])}
                    opacity={dim ? 0.35 : 1}
                    className="transition-opacity duration-100 motion-reduce:transition-none"
                  />
                  {labels && (
                    <text x={x + barW / 2} y={yTop - 5} textAnchor="middle" className="fill-ink text-[10px] font-medium tabular-nums">
                      {pct(p.rate)}
                    </text>
                  )}
                  {/* Hit area: the full column height, wider than thin bars. */}
                  <rect
                    x={x - gap / 2}
                    y={M.top}
                    width={barW + gap}
                    height={plotH}
                    fill="transparent"
                    tabIndex={0}
                    aria-label={`${p.variant}, ${g.label}: ${pct(p.rate)}`}
                    onMouseEnter={() => setHover({ g: gi, v: vi })}
                    onFocus={() => setHover({ g: gi, v: vi })}
                    onBlur={() => setHover(null)}
                    className="cursor-default outline-none"
                  />
                </g>
              );
            })}
            <text x={M.left + groupW * gi + groupW / 2} y={HEIGHT - M.bottom + 18} textAnchor="middle" className={cx("fill-ink text-xs", g.total && "font-semibold")}>
              {g.label}
            </text>
          </g>
        ))}
      </svg>
      {hover && h && h.rate !== null && (
        <Tip x={barX(hover.g, hover.v) + barW} y={y(h.rate)} width={width}>
          <p className="mb-1 text-muted">{data[hover.g].label}</p>
          <PointLine p={h} style={styles[h.variant]} />
          {h.purchases !== null && h.sessions !== null && (
            <p className="mt-1 tabular-nums text-muted">
              {count.format(h.purchases)} purchases ÷ {count.format(h.sessions)} sessions
            </p>
          )}
        </Tip>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Lines over time                                                     */
/* ------------------------------------------------------------------ */

function LineChart({ width, data, variants, styles }: { width: number; data: TimePoint[]; variants: string[]; styles: Record<string, VariantStyle> }) {
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const rates = data.flatMap((d) => d.points.map((p) => p.rate).filter((r): r is number => r !== null));
  const lo = Math.min(...rates);
  const hi = Math.max(...rates);
  const pad = (hi - lo) * 0.08 || hi * 0.1 || 0.01;
  const ticks = niceTicks(Math.max(0, lo - pad), hi + pad);
  const plotH = HEIGHT - M.top - M.bottom;
  const y = (v: number) => M.top + plotH * (1 - (v - ticks[0]) / (ticks.at(-1)! - ticks[0]));
  const t0 = Date.parse(data[0].date);
  const t1 = Date.parse(data.at(-1)!.date);
  const plotW = width - M.left - M.right;
  const x = (iso: string) => M.left + (plotW * (Date.parse(iso) - t0)) / Math.max(t1 - t0, 1);

  // About one date label per 90px, always including the first and last.
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(plotW / 90))));
  const xTicks = data.map((d, i) => ({ d, i })).filter(({ i }) => i % every === 0 && data.length - 1 - i >= every / 2);
  xTicks.push({ d: data.at(-1)!, i: data.length - 1 });

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box) return;
    const px = e.clientX - box.left;
    let best = 0;
    for (let i = 1; i < data.length; i++) if (Math.abs(x(data[i].date) - px) < Math.abs(x(data[best].date) - px)) best = i;
    setHover(best);
  }

  const markers = data.length <= 31;
  const h = hover !== null ? data[hover] : null;
  return (
    <>
      <svg
        ref={svgRef}
        width={width}
        height={HEIGHT}
        role="img"
        aria-label="Running conversion rate over time, one line per variant"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") setHover((i) => Math.min(data.length - 1, (i ?? -1) + 1));
          if (e.key === "ArrowLeft") setHover((i) => Math.max(0, (i ?? data.length) - 1));
        }}
        onBlur={() => setHover(null)}
        className="outline-none focus-visible:outline-2 focus-visible:outline-ink"
      >
        <YAxis ticks={ticks} y={y} width={width} />
        {xTicks.map(({ d, i }) => (
          <text
            key={d.date}
            x={x(d.date)}
            y={HEIGHT - M.bottom + 18}
            // The first and last labels sit inside the chart, never cut off at its edges.
            textAnchor={i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"}
            className="fill-muted text-[11px]"
          >
            {shortDate(d.date)}
          </text>
        ))}
        {h && <line x1={x(h.date)} x2={x(h.date)} y1={M.top} y2={HEIGHT - M.bottom} stroke="var(--color-line-strong)" />}
        {variants.map((v, vi) => {
          const s = styles[v];
          const pts = data.map((d) => ({ date: d.date, r: d.points[vi]?.rate ?? null })).filter((p): p is { date: string; r: number } => p.r !== null);
          if (!pts.length) return null;
          const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.r).toFixed(1)}`).join(" ");
          return (
            <g key={v}>
              <path d={d} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.patterned ? "5 4" : undefined} />
              {(markers || h) &&
                pts
                  .filter((p) => (h ? p.date === h.date : true))
                  .map((p) => (
                    <circle key={p.date} cx={x(p.date)} cy={y(p.r)} r={h ? 4.5 : 2.5} fill={s.color} stroke="var(--color-surface)" strokeWidth="2" />
                  ))}
            </g>
          );
        })}
      </svg>
      {h && (
        <Tip x={x(h.date)} y={M.top} width={width}>
          <p className="mb-1 text-muted">Up to {shortDate(h.date)}</p>
          {[...h.points]
            .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1))
            .map((p) => (
              <PointLine key={p.variant} p={p} style={styles[p.variant]} />
            ))}
        </Tip>
      )}
    </>
  );
}

