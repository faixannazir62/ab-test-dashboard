"use client";

import { formatLift, formatPValue, formatValue } from "@/lib/format";
import { funnelSteps, liftRows, type Comparison, type ComparisonCell, type ComparisonRow } from "@/lib/view-model";
import { GroupedBars, Legend, Swatch, TipBody, useTooltip, variantColor } from "./chart-parts";
import { cx, LiftBadge, Panel, PanelHeader } from "./ui";

/**
 * The visual summary: headline numbers, the purchase funnel, what changed vs
 * the baseline, and rates side by side. Every figure comes from the same
 * Comparison as the table, so the charts and the table always agree.
 *
 * Built for growth: chart size depends only on variants × metrics (never on
 * row count), long lists scroll inside their panel, and names truncate.
 */
interface Props {
  comparison: Comparison;
  /** All variants of the test, in order (fixes each variant's colour). */
  allVariants: string[];
  baseline: string;
}

const HEADLINE_KEYS = ["conversion_rate", "revenue_per_visitor", "aov", "revenue"];

export function Visuals({ comparison, allVariants, baseline }: Props) {
  const legend = comparison.rows[0]?.cells.map((c) => ({ label: c.variant, color: variantColor(allVariants, c.variant) })) ?? [];
  const funnel = funnelSteps(comparison);
  const lifts = liftRows(comparison);
  const rates = comparison.rows.filter((r) => r.def.format === "rate" && !r.isVolume && r.cells.some((c) => c.value !== null));

  return (
    <div className="space-y-6">
      <HeadlineCards comparison={comparison} allVariants={allVariants} baseline={baseline} />

      <div className="grid gap-6 lg:grid-cols-2">
        {funnel.length > 0 && (
          <Panel labelledBy="funnel-title">
            <PanelHeader
              id="funnel-title"
              title="Purchase funnel"
              subtitle="Share of sessions that reached each step. Shown as a share, so variants with different traffic compare fairly."
              actions={<Legend items={legend} />}
            />
            <div className="max-h-[30rem] overflow-y-auto px-5 pb-5" data-chart-scroll>
              <FunnelChart comparison={comparison} allVariants={allVariants} />
            </div>
          </Panel>
        )}

        {lifts.length > 0 && (
          <Panel labelledBy="lift-title">
            <PanelHeader
              id="lift-title"
              title={`What changed compared with ${baseline}`}
              subtitle="Rates and averages only; totals are left out because they mostly reflect how much traffic each variant got."
              actions={<LiftLegend />}
            />
            <div className="max-h-[30rem] overflow-y-auto px-5 pb-5" data-chart-scroll>
              <LiftChart rows={lifts} allVariants={allVariants} baseline={baseline} />
            </div>
          </Panel>
        )}
      </div>

      {rates.length > 1 && (
        <Panel labelledBy="rates-title">
          <PanelHeader id="rates-title" title="Rates side by side" subtitle="Every rate in the data on one shared scale from 0." actions={<Legend items={legend} />} />
          <div className="max-h-[32rem] overflow-y-auto px-5 pb-5" data-chart-scroll>
            <RateBars rows={rates} allVariants={allVariants} />
          </div>
        </Panel>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Headline cards                                                      */
/* ------------------------------------------------------------------ */

function HeadlineCards({ comparison, allVariants, baseline }: Props) {
  const rows = HEADLINE_KEYS.map((k) => comparison.rows.find((r) => r.def.key === k)).filter((r): r is ComparisonRow => !!r);
  if (!rows.length) return null;
  return (
    <section aria-label="Headline numbers" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {rows.map((row) => (
        <article key={row.def.key} className="rounded-xl border border-line bg-surface p-5">
          <h3 className="text-sm font-medium text-muted">{row.def.label}</h3>
          <ul className="mt-3 max-h-56 space-y-3 overflow-y-auto">
            {row.cells.map((c) => (
              <li key={c.variant} className="flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-2xl font-semibold leading-tight tabular-nums text-ink">{formatValue(c.value, row.def.format)}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                    <Swatch color={variantColor(allVariants, c.variant)} />
                    <span className="truncate" title={c.variant}>{c.variant}</span>
                    {c.isBaseline && <span className="shrink-0">(baseline)</span>}
                  </p>
                </div>
                {!c.isBaseline && (
                  <span className="mb-0.5 shrink-0">
                    <LiftBadge
                      lift={c.lift}
                      higherIsBetter={row.def.higherIsBetter}
                      neutral={row.isVolume}
                      title={row.isVolume ? `Compared with ${baseline}. Totals depend on traffic, so this isn't marked good or bad.` : `Compared with ${baseline}`}
                    />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Funnel                                                              */
/* ------------------------------------------------------------------ */

function FunnelChart({ comparison, allVariants }: { comparison: Comparison; allVariants: string[] }) {
  const steps = funnelSteps(comparison);
  const max = Math.max(0, ...steps.flatMap((s) => s.values.map((v) => v.shareOfSessions ?? 0)));
  return (
    <GroupedBars
      allVariants={allVariants}
      max={max}
      groups={steps.map((s) => ({
        key: s.key,
        label: s.label,
        bars: s.values.map((v) => ({
          variant: v.variant,
          value: v.shareOfSessions,
          text: formatValue(v.shareOfSessions, "rate"),
          ariaLabel: `${v.variant}, ${s.label}: ${formatValue(v.shareOfSessions, "rate")} of sessions (${formatValue(v.count, "integer")})`,
          tooltip: (
            <TipBody
              title={`${v.variant}: ${s.label.toLowerCase()}`}
              color={variantColor(allVariants, v.variant)}
              rows={[
                ["Count", formatValue(v.count, "integer")],
                ["Of sessions", formatValue(v.shareOfSessions, "rate")],
                // The first step's previous step is sessions, already shown above.
                ...(s.previousLabel === "Sessions" ? [] : [[`Of “${s.previousLabel.toLowerCase()}”`, formatValue(v.fromPrevious, "rate")] as [string, string]]),
              ]}
            />
          ),
        })),
      }))}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Lift (diverging bars)                                               */
/* ------------------------------------------------------------------ */

/** Round the axis out to a readable step. */
function niceMax(v: number): number {
  const steps = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10];
  return steps.find((s) => s >= v) ?? Math.ceil(v);
}

type Tone = "good" | "bad" | "neutral";

function toneOf(row: ComparisonRow, c: ComparisonCell): Tone {
  if (c.lift === null || Math.abs(c.lift) < 0.00005) return "neutral";
  // Conversion rate has a significance test: a change that could be chance stays grey.
  if (c.significance && !c.significance.significant) return "neutral";
  const better = row.def.higherIsBetter ? c.lift > 0 : c.lift < 0;
  return better ? "good" : "bad";
}

function LiftLegend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legend">
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-good" />Better</li>
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-bad" />Worse</li>
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-neutral" />Could be chance</li>
    </ul>
  );
}

function LiftChart({ rows, allVariants, baseline }: { rows: ComparisonRow[]; allVariants: string[]; baseline: string }) {
  const { ref, bind, tooltip } = useTooltip();
  const extents = rows.flatMap((r) =>
    r.cells.filter((c) => !c.isBaseline).flatMap((c) => [Math.abs(c.lift ?? 0), ...(c.interval ? [Math.abs(c.interval.low), Math.abs(c.interval.high)] : [])]),
  );
  const max = niceMax(Math.max(0.05, ...extents));
  const pos = (x: number) => 50 + (Math.max(-max, Math.min(max, x)) / max) * 50; // % from the left
  const tick = (t: number) => (t === 0 ? "0" : `${t > 0 ? "+" : "−"}${Math.round(Math.abs(t) * 1000) / 10}%`);

  return (
    <div ref={ref} className="relative">
      <div className="space-y-4">
        {rows.map((row) => {
          const challengers = row.cells.filter((c) => !c.isBaseline);
          const sig = challengers.length === 1 ? challengers[0].significance : undefined;
          return (
            <div key={row.def.key} role="group" aria-label={row.def.label}>
              <p className="text-sm font-semibold text-ink">
                {row.def.label}
                {sig && (
                  <span className="ml-2 text-xs font-normal text-muted">
                    {sig.significant ? "Significant" : "Could be chance"}, p = {formatPValue(sig.pValue)}
                  </span>
                )}
              </p>
              <div className="mt-1.5 space-y-1.5">
                {challengers.map((c) => {
                  const tone = toneOf(row, c);
                  const lift = c.lift ?? 0;
                  const left = Math.min(pos(0), pos(lift));
                  const width = Math.abs(pos(lift) - pos(0));
                  const color = tone === "good" ? "bg-good" : tone === "bad" ? "bg-bad" : "bg-neutral";
                  const tipRows: Array<[string, string]> = [
                    [baseline, formatValue(row.cells.find((x) => x.isBaseline)?.value ?? null, row.def.format)],
                    [c.variant, formatValue(c.value, row.def.format)],
                    ["Change", formatLift(c.lift)],
                  ];
                  if (c.interval) tipRows.push(["95% interval", `${formatLift(c.interval.low)} to ${formatLift(c.interval.high)}`]);
                  if (c.significance) tipRows.push(["p-value", formatPValue(c.significance.pValue)]);
                  return (
                    <div key={c.variant} className="grid grid-cols-[minmax(4.5rem,7rem)_1fr_4.5rem] items-center gap-3">
                      <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
                        <Swatch color={variantColor(allVariants, c.variant)} />
                        <span className="truncate" title={c.variant}>{c.variant}</span>
                      </span>
                      <div
                        tabIndex={0}
                        role="img"
                        aria-label={`${row.def.label}, ${c.variant}: ${formatLift(c.lift)} compared with ${baseline}${tone === "neutral" && c.significance ? ", could be chance" : ""}`}
                        {...bind(<TipBody title={`${row.def.label}: ${c.variant}`} rows={tipRows} />)}
                        className="relative h-3.5 rounded outline-offset-2"
                      >
                        <span aria-hidden="true" className="absolute inset-y-[-3px] left-1/2 w-px bg-ink/50" />
                        {c.lift !== null && (
                          <span
                            aria-hidden="true"
                            className={cx("absolute inset-y-0", color, lift >= 0 ? "rounded-r-[4px]" : "rounded-l-[4px]")}
                            style={{ left: `${left}%`, width: `${Math.max(width, 0.4)}%` }}
                          />
                        )}
                        {c.interval && (
                          <span
                            aria-hidden="true"
                            className="absolute top-1/2 h-px -translate-y-1/2 bg-ink before:absolute before:-top-1 before:left-0 before:h-2 before:w-px before:bg-ink after:absolute after:-top-1 after:right-0 after:h-2 after:w-px after:bg-ink"
                            style={{ left: `${pos(c.interval.low)}%`, width: `${pos(c.interval.high) - pos(c.interval.low)}%` }}
                          />
                        )}
                      </div>
                      <span className={cx("text-right text-xs font-semibold tabular-nums", tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : "text-ink")}>
                        {c.lift === null ? "—" : `${lift > 0 ? "▲" : lift < 0 ? "▼" : ""} ${formatLift(c.lift)}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-[minmax(4.5rem,7rem)_1fr_4.5rem] gap-3 text-xs text-muted" aria-hidden="true">
        <span />
        <div className="flex justify-between">
          <span>{tick(-max)}</span>
          <span>{tick(0)}</span>
          <span>{tick(max)}</span>
        </div>
        <span />
      </div>
      <p className="mt-3 text-xs text-muted">
        Only conversion rate has a significance test. Its black line is the 95% confidence interval; if it crosses 0, the change could be chance.
      </p>
      {tooltip}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Rates                                                               */
/* ------------------------------------------------------------------ */

function RateBars({ rows, allVariants }: { rows: ComparisonRow[]; allVariants: string[] }) {
  const max = Math.max(0, ...rows.flatMap((r) => r.cells.map((c) => c.value ?? 0)));
  return (
    <div className="grid gap-x-10 gap-y-5 md:grid-cols-2">
      {rows.map((row) => (
        <GroupedBars
          key={row.def.key}
          allVariants={allVariants}
          max={max}
          groups={[
            {
              key: row.def.key,
              label: row.def.label,
              note: row.def.higherIsBetter ? undefined : "lower is better",
              bars: row.cells.map((c) => ({
                variant: c.variant,
                value: c.value,
                text: formatValue(c.value, "rate"),
                ariaLabel: `${row.def.label}, ${c.variant}: ${formatValue(c.value, "rate")}`,
                tooltip: (
                  <TipBody
                    title={`${row.def.label}: ${c.variant}`}
                    color={variantColor(allVariants, c.variant)}
                    rows={[["Value", formatValue(c.value, "rate")], ...(c.isBaseline ? [] : [["Change", formatLift(c.lift)] as [string, string]])]}
                  />
                ),
              })),
            },
          ]}
        />
      ))}
    </div>
  );
}
