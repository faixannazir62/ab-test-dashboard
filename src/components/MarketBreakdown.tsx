import { useMemo } from "react";
import { computeMetric, relativeLift, type DataIndex } from "@/lib/analysis";
import { formatValue } from "@/lib/format";
import type { MetricDefinition } from "@/lib/types";
import { cx, FieldLabel, inputClass, LiftBadge, Panel, PanelHeader } from "./ui";

interface Props {
  index: DataIndex;
  testId: string;
  markets: string[];
  variants: string[];
  baseline: string;
  defs: MetricDefinition[];
  metricKey: string;
  onMetricChange: (key: string) => void;
  labelOf: (k: string) => string;
}

/** One metric, broken down by market, so blended totals can be sanity-checked. */
export function MarketBreakdown({ index, testId, markets, variants, baseline, defs, metricKey, onMetricChange, labelOf }: Props) {
  const def = defs.find((d) => d.key === metricKey) ?? defs[0];

  const table = useMemo(() => {
    if (!def) return [];
    const segments = [...markets.map((m) => ({ label: m, markets: [m], total: false })), { label: "All markets", markets, total: true }];
    return segments.map((s) => {
      const values = variants.map((v) => computeMetric(index, testId, v, s.markets, def, labelOf));
      const base = values[variants.indexOf(baseline)]?.value ?? null;
      return { ...s, cells: values.map((c, i) => ({ ...c, lift: variants[i] === baseline ? undefined : relativeLift(c.value, base) })) };
    });
  }, [def, index, testId, markets, variants, baseline, labelOf]);

  if (!def) return null;

  return (
    <Panel labelledBy="by-market">
      <PanelHeader
        id="by-market"
        title="By market"
        subtitle="One metric in each market. The last row is the combined figure used when all markets are selected."
        actions={
          <div className="w-full sm:w-64">
            <FieldLabel htmlFor="breakdown-metric">Metric</FieldLabel>
            <select id="breakdown-metric" className={inputClass} value={def.key} onChange={(e) => onMetricChange(e.target.value)}>
              {defs.map((d) => (
                <option key={d.key} value={d.key}>{d.label}</option>
              ))}
            </select>
          </div>
        }
      />
      <div className="overflow-x-auto border-t border-line">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className="border-b border-line text-left">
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
