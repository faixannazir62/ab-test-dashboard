import { useMemo } from "react";
import { computeMetric, relativeLift, type DataIndex, type Segment } from "@/lib/analysis";
import { formatValue } from "@/lib/format";
import type { MetricDefinition } from "@/lib/types";
import { variantColor } from "./chart-parts";
import { Select } from "./Select";
import { cx, FieldLabel, LiftBadge, Panel, PanelHeader } from "./ui";

interface Props {
  index: DataIndex;
  testId: string;
  markets: string[];
  /** Every segment of the test (all markets and periods). */
  segments: Segment[];
  variants: string[];
  /** All variants of the test, in order (fixes each variant's bar colour). */
  allVariants: string[];
  baseline: string;
  defs: MetricDefinition[];
  metricKey: string;
  onMetricChange: (key: string) => void;
  labelOf: (k: string) => string;
}

/** One metric, broken down by market, so blended totals can be sanity-checked. */
export function MarketBreakdown({ index, testId, markets, segments, variants, allVariants, baseline, defs, metricKey, onMetricChange, labelOf }: Props) {
  const def = defs.find((d) => d.key === metricKey) ?? defs[0];

  const table = useMemo(() => {
    if (!def) return [];
    const ids = (ms: string[]) => segments.filter((s) => ms.includes(s.market)).map((s) => s.id);
    const rows = [...markets.map((m) => ({ label: m, segs: ids([m]), total: false })), { label: "All markets", segs: ids(markets), total: true }];
    return rows.map((s) => {
      const values = variants.map((v) => computeMetric(index, testId, v, s.segs, def, labelOf));
      const base = values[variants.indexOf(baseline)]?.value ?? null;
      return { ...s, cells: values.map((c, i) => ({ ...c, lift: variants[i] === baseline ? undefined : relativeLift(c.value, base) })) };
    });
  }, [def, index, testId, markets, segments, variants, baseline, labelOf]);

  if (!def) return null;
  // Shared scale for the in-cell bars: the largest value in the table.
  const barMax = Math.max(0, ...table.flatMap((r) => r.cells.map((c) => c.value ?? 0)));

  return (
    <Panel labelledBy="by-market">
      <PanelHeader
        id="by-market"
        title="By market"
        subtitle="One metric in each market. The last row is the combined figure used when all markets are selected."
        actions={
          <div className="w-full sm:w-64">
            <FieldLabel id="breakdown-metric-label">Metric</FieldLabel>
            <Select labelId="breakdown-metric-label" value={def.key} onChange={onMetricChange} options={defs.map((d) => ({ value: d.key, label: d.label }))} />
          </div>
        }
      />
      <div className="max-h-[32rem] overflow-auto border-t border-line">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className="sticky top-0 z-10 border-b border-line bg-surface text-left">
              <th scope="col" className="px-5 py-3 font-medium text-muted">Market</th>
              {variants.map((v) => (
                <th key={v} scope="col" className="px-4 py-3 font-semibold text-ink">{v}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.map((row) => (
              <tr key={row.label} className={cx("border-b border-line last:border-0", row.total && "bg-canvas")}>
                <th scope="row" className={cx("px-5 py-3 text-left text-ink", row.total ? "font-semibold" : "font-medium")}>{row.label}</th>
                {row.cells.map((c, i) => (
                  <td key={variants[i]} className="px-4 py-3" title={c.method}>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={cx("text-ink", row.total && "font-semibold")}>{formatValue(c.value, def.format)}</span>
                      {c.lift !== undefined && <LiftBadge lift={c.lift} higherIsBetter={def.higherIsBetter} neutral={def.aggregation.kind === "sum"} />}
                    </span>
                    {c.value !== null && barMax > 0 && (
                      <span aria-hidden="true" className="mt-1.5 block h-1.5 w-full max-w-[10rem] rounded-r bg-canvas">
                        <span className="block h-full rounded-r-[4px]" style={{ width: `${(Math.max(0, c.value) / barMax) * 100}%`, background: variantColor(allVariants, variants[i]) }} />
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
