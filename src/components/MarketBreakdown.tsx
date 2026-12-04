import { useMemo } from "react";
import { computeMetric, relativeLift, type DataIndex, type Segment } from "@/lib/analysis";
import { formatValue } from "@/lib/format";
import type { MetricDefinition } from "@/lib/types";
import { Select } from "./Select";
import { VariantDot } from "./ConversionChart";
import type { VariantStyle } from "@/lib/variant-colors";
import { Badge, cx, FieldLabel, LiftBadge, Panel, PanelHeader } from "./ui";

interface Props {
  index: DataIndex;
  testId: string;
  markets: string[];
  /** Every segment of the test (all markets and periods). */
  segments: Segment[];
  variants: string[];
  baseline: string;
  defs: MetricDefinition[];
  metricKey: string;
  onMetricChange: (key: string) => void;
  labelOf: (k: string) => string;
  /** The Market filter: one market, or null for all. Its row is highlighted because it matches the table above. */
  selected: string | null;
  styles: Record<string, VariantStyle>;
}

/** One metric, broken down by market, so blended totals can be sanity-checked. */
/**
 * Always lists every market, whatever the Market filter: the point is to compare
 * them. The row that matches the table above (the selected market, or "All
 * markets") is highlighted.
 */
export function MarketBreakdown({ index, testId, markets, segments, variants, baseline, defs, metricKey, onMetricChange, labelOf, selected, styles }: Props) {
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

  return (
    <Panel labelledBy="by-market">
      <PanelHeader
        id="by-market"
        title="By market"
        subtitle={
          selected
            ? `${selected} is highlighted. The other markets are listed too, so you can compare them.`
            : "Every market side by side, with all markets combined in the last row."
        }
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
            {table.map((row) => {
              const current = selected ? row.label === selected && !row.total : row.total;
              return (
                <tr
                  key={row.label}
                  aria-current={current ? "true" : undefined}
                  className={cx("border-b border-line last:border-0", current && "bg-canvas shadow-[inset_3px_0_0_var(--color-ink)]")}
                >
                  <th scope="row" className={cx("px-5 py-3 text-left text-ink", row.total ? "font-semibold" : "font-medium")}>
                    {row.label}
                  </th>
                  {row.cells.map((c, i) => (
                    <td key={variants[i]} className="px-4 py-3" title={c.method}>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className={cx("text-ink", row.total && "font-semibold")}>{formatValue(c.value, def.format)}</span>
                        {c.lift !== undefined && <LiftBadge lift={c.lift} higherIsBetter={def.higherIsBetter} neutral={def.aggregation.kind === "sum"} />}
                      </span>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
