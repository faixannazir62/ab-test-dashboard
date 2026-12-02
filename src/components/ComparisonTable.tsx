import { Fragment } from "react";
import { describeAggregation, GROUP_ORDER } from "@/lib/metrics";
import { formatDelta, formatPValue, formatValue } from "@/lib/format";
import type { ComparisonRow } from "@/lib/view-model";
import { Badge, Card, CardHeader, cx, LiftBadge } from "./ui";

interface Props {
  rows: ComparisonRow[];
  variants: string[];
  baseline: string;
  sessionsByVariant: Record<string, number | null>;
  labelOf: (key: string) => string;
  marketLabel: string;
}

/** Funnel counts that are also shown as a share of sessions. */
const SHOW_SHARE_OF_SESSIONS = new Set(["add_to_cart", "checkout_started", "purchases"]);

export function ComparisonTable({ rows, variants, baseline, sessionsByVariant, labelOf, marketLabel }: Props) {
  const groups = GROUP_ORDER.map((g) => ({ group: g, rows: rows.filter((r) => r.def.group === g) })).filter((g) => g.rows.length);

  return (
    <Card>
      <CardHeader
        title="Variant comparison"
        subtitle={<>Side-by-side for <strong className="font-medium text-ink">{marketLabel}</strong>. Lift is relative to <strong className="font-medium text-ink">{baseline}</strong>; hover a value to see how it was calculated.</>}
      />
      {rows.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted">No metrics match the current filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left">
                <th scope="col" className="sticky left-0 z-10 w-[30%] bg-surface px-5 py-3 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  Metric
                </th>
                {variants.map((v) => (
                  <th key={v} scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-muted">
                    <span className="text-ink">{v}</span>
                    {v === baseline && <span className="ml-2 normal-case"><Badge tone="info">Baseline</Badge></span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map(({ group, rows: groupRows }) => (
                <Fragment key={group}>
                  <tr className="bg-canvas/70">
                    <th colSpan={variants.length + 1} scope="colgroup" className="px-5 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">
                      {group}
                      {group === "Additional" && <span className="ml-2 font-normal normal-case tracking-normal">— auto-detected from the data</span>}
                      {group === "Supporting" && <span className="ml-2 font-normal normal-case tracking-normal">— inputs to the calculated metrics</span>}
                    </th>
                  </tr>
                  {groupRows.map((row) => (
                    <MetricRow key={row.def.key} row={row} sessionsByVariant={sessionsByVariant} labelOf={labelOf} />
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function MetricRow({ row, sessionsByVariant, labelOf }: { row: ComparisonRow; sessionsByVariant: Record<string, number | null>; labelOf: (k: string) => string }) {
  const { def } = row;
  return (
    <tr className="border-b border-line last:border-0 hover:bg-canvas/50">
      <th scope="row" className="sticky left-0 z-10 bg-surface px-5 py-3.5 text-left align-top font-normal">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-ink">{def.label}</span>
          {def.discovered && <Badge tone="info">New</Badge>}
        </div>
        <p className="mt-0.5 text-xs text-muted">
          {def.description ? `${def.description} ` : ""}
          {!def.higherIsBetter && <span className="whitespace-nowrap">Lower is better. </span>}
        </p>
        <p className="mt-0.5 text-[11px] text-muted/80">{describeAggregation(def.aggregation, labelOf)}</p>
      </th>
      {row.cells.map((cell) => {
        const width = row.max > 0 && cell.value !== null ? Math.max(2, (Math.abs(cell.value) / row.max) * 100) : 0;
        const sessions = sessionsByVariant[cell.variant];
        const share = SHOW_SHARE_OF_SESSIONS.has(def.key) && cell.value !== null && sessions ? cell.value / sessions : null;
        return (
          <td key={cell.variant} className="px-4 py-3.5 align-top">
            <div className="flex items-baseline gap-2" title={cell.method}>
              <span className={cx("text-base font-semibold tabular-nums", cell.isBest ? "text-good" : "text-ink")}>
                {formatValue(cell.value, def.format)}
              </span>
              {cell.isBest && <span className="text-[11px] font-medium text-good">Best</span>}
            </div>
            <div className="mt-1.5 h-1 w-full max-w-[160px] rounded-full bg-neutral-soft" aria-hidden="true">
              <div className={cx("h-1 rounded-full", cell.isBaseline ? "bg-muted/50" : "bg-accent")} style={{ width: `${width}%` }} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {cell.isBaseline ? (
                <span className="text-[11px] text-muted">Baseline</span>
              ) : (
                <>
                  <LiftBadge
                    lift={cell.lift}
                    higherIsBetter={def.higherIsBetter}
                    neutral={row.isVolume}
                    title={row.isVolume ? "Volume metric — depends on traffic, so not marked good/bad" : "Relative lift vs baseline"}
                  />
                  <span className="text-[11px] tabular-nums text-muted">{formatDelta(cell.delta, def.format)}</span>
                </>
              )}
            </div>
            {share !== null && <p className="mt-1 text-[11px] tabular-nums text-muted">{formatValue(share, "rate")} of sessions</p>}
            {cell.significance && (
              <p className="mt-1.5">
                <Badge
                  tone={!cell.significance.significant ? "neutral" : (cell.lift ?? 0) > 0 === def.higherIsBetter ? "good" : "bad"}
                  title={`Two-proportion z-test vs baseline: z = ${cell.significance.z.toFixed(2)}`}
                >
                  {cell.significance.significant ? "Significant" : "Not significant"} · p {formatPValue(cell.significance.pValue)}
                </Badge>
              </p>
            )}
          </td>
        );
      })}
    </tr>
  );
}
