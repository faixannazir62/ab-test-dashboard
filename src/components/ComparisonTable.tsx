import { Fragment } from "react";
import { describeAggregation, GROUP_LABELS, GROUP_ORDER } from "@/lib/metrics";
import { formatDelta, formatLift, formatP, formatValue } from "@/lib/format";
import type { ComparisonRow } from "@/lib/view-model";
import { TipLine, Tooltip } from "./Tooltip";
import { VariantDot } from "./ConversionChart";
import type { VariantStyle } from "@/lib/variant-colors";
import { Badge, cx, LiftBadge, Panel, PanelHeader } from "./ui";

interface Props {
  rows: ComparisonRow[];
  variants: string[];
  baseline: string;
  sessionsByVariant: Record<string, number | null>;
  labelOf: (key: string) => string;
  styles: Record<string, VariantStyle>;
  marketLabel: string;
}

/** Funnel counts that are also shown as a share of sessions. */
const SHOW_SHARE_OF_SESSIONS = new Set(["add_to_cart", "checkout_started", "purchases"]);

export function ComparisonTable({ rows, variants, baseline, sessionsByVariant, labelOf, marketLabel, styles }: Props) {
  const groups = GROUP_ORDER.map((g) => ({ group: g, rows: rows.filter((r) => r.def.group === g) })).filter((g) => g.rows.length);

  return (
    <Panel labelledBy="all-metrics">
      <PanelHeader
        id="all-metrics"
        title="All metrics, side by side"
        subtitle={`${marketLabel}, compared with ${baseline}.`}
        info={
          <Tooltip
            label="How to read this table"
            content={
              <>
                <TipLine label="Green">better than {baseline} for that metric (higher, or lower where lower is better).</TipLine>
                <TipLine label="Red">worse than {baseline}.</TipLine>
                <TipLine label="Grey">counts like sessions that mostly depend on how much traffic a variant got, so they aren&apos;t good or bad.</TipLine>
                <TipLine label="Best">the top variant for that metric.</TipLine>
                <TipLine>Hover the (i) by a metric for its formula, or any value for its exact calculation.</TipLine>
              </>
            }
          />
        }
      />
      {rows.length === 0 ? (
        <p className="border-t border-line px-5 py-10 text-center text-sm text-muted">No metrics match these filters. Clear the search or choose another metric group.</p>
      ) : (
        <div className="overflow-x-auto border-t border-line">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left">
                <th scope="col" className="sticky left-0 z-10 w-[32%] bg-surface px-5 py-3 font-medium text-muted">Metric</th>
                {variants.map((v) => (
                  <th key={v} scope="col" className="px-4 py-3 font-semibold text-ink">
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        {styles[v] && <VariantDot style={styles[v]} />}
                        {v}
                      </span>
                      {v === baseline && <Badge>Baseline</Badge>}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map(({ group, rows: groupRows }) => (
                <Fragment key={group}>
                  <tr className="border-b border-line bg-canvas">
                    <th colSpan={variants.length + 1} scope="colgroup" className="px-5 py-2 text-left font-semibold text-ink">
                      {GROUP_LABELS[group]}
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
    </Panel>
  );
}

function MetricRow({ row, sessionsByVariant, labelOf }: { row: ComparisonRow; sessionsByVariant: Record<string, number | null>; labelOf: (k: string) => string }) {
  const { def } = row;
  return (
    <tr className="border-b border-line last:border-0">
      <th scope="row" className="sticky left-0 z-10 bg-surface px-5 py-4 text-left align-top font-normal">
        <span className="flex items-center gap-1.5">
          <span className="font-semibold text-ink">{def.label}</span>
          <Tooltip
            label={`How ${def.label} is calculated`}
            content={
              <>
                <p className="font-semibold">{def.label}</p>
                {def.description && <TipLine label="Definition">{def.description}</TipLine>}
                <TipLine label="Across markets">{describeAggregation(def.aggregation, labelOf)}.</TipLine>
                <TipLine label="Direction">{def.higherIsBetter ? "higher is better" : "lower is better"}.</TipLine>
                <TipLine label="Colours">
                  {row.isVolume
                    ? "a count that depends on traffic, so its change stays grey."
                    : "green when it moves the good way vs the baseline, red when it moves the bad way."}
                </TipLine>
                {def.key === "conversion_rate" && <TipLine label="Significance">two-proportion z-test at 95% confidence against the baseline.</TipLine>}
              </>
            }
          />
        </span>
        {def.description && <span className="mt-1 block text-xs text-muted">{def.description}</span>}
        <span className="mt-1 block text-xs text-muted">
          {describeAggregation(def.aggregation, labelOf)}.{!def.higherIsBetter && " Lower is better."}
        </span>
      </th>
      {row.cells.map((cell) => {
        const sessions = sessionsByVariant[cell.variant];
        const share = SHOW_SHARE_OF_SESSIONS.has(def.key) && cell.value !== null && sessions ? cell.value / sessions : null;
        return (
          <td key={cell.variant} className="px-4 py-4 align-top">
            <p className="flex items-baseline gap-2">
              <Tooltip
                label={`${def.label} for ${cell.variant}`}
                className={cx("text-base font-semibold", cell.isBest ? "text-good" : "text-ink")}
                content={
                  <>
                    <p className="font-semibold">
                      {def.label}, {cell.variant}: {formatValue(cell.value, def.format)}
                    </p>
                    <TipLine label="Calculation">{cell.method}</TipLine>
                    {!cell.isBaseline && cell.lift !== null && (
                      <TipLine label="Change vs baseline">
                        {formatLift(cell.lift)} ({formatDelta(cell.delta, def.format)})
                      </TipLine>
                    )}
                  </>
                }
              >
                {formatValue(cell.value, def.format)}
              </Tooltip>
              {cell.isBest && <span className="text-xs font-medium text-good">Best</span>}
            </p>
            {!cell.isBaseline && (
              <p className="mt-2 flex flex-wrap items-center gap-2">
                <LiftBadge
                  lift={cell.lift}
                  higherIsBetter={def.higherIsBetter}
                  neutral={row.isVolume}
                  title={row.isVolume ? "Depends on traffic, so not marked as good or bad" : "Change compared with the baseline"}
                />
                <span className="text-xs text-muted">{formatDelta(cell.delta, def.format)}</span>
              </p>
            )}
            {share !== null && <p className="mt-1.5 text-xs text-muted">{formatValue(share, "rate")} of sessions</p>}
            {cell.significance && (
              <p className={cx("mt-1.5 text-xs font-medium", !cell.significance.significant ? "text-muted" : (cell.lift ?? 0) > 0 === def.higherIsBetter ? "text-good" : "text-bad")}>
                {cell.significance.significant ? "Significant" : "Not significant"}, {formatP(cell.significance.pValue)}
              </p>
            )}
          </td>
        );
      })}
    </tr>
  );
}
