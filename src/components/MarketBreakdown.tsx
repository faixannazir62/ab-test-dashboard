import { useMemo } from "react";
import { computeMetric, relativeLift, type DataIndex } from "@/lib/analysis";
import { formatValue } from "@/lib/format";
import type { MetricDefinition } from "@/lib/types";
import { Card, CardHeader, cx, FieldLabel, LiftBadge, selectClass } from "./ui";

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
    <Card>
      <CardHeader
        title="Market breakdown"
        subtitle="One metric per market — the bottom row is the blended total used above when all markets are selected."
        actions={
          <div className="w-full sm:w-60">
            <FieldLabel htmlFor="breakdown-metric">Metric</FieldLabel>
            <select id="breakdown-metric" className={selectClass} value={def.key} onChange={(e) => onMetricChange(e.target.value)}>
              {defs.map((d) => (
                <option key={d.key} value={d.key}>{d.label}</option>
              ))}
            </select>
          </div>
        }
      />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className="border-b border-line text-left">
              <th scope="col" className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wide text-muted">Market</th>
              {variants.map((v) => (
                <th key={v} scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-ink">{v}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.map((row) => (
              <tr key={row.label} className={cx("border-b border-line last:border-0", row.total && "bg-canvas/70 font-semibold")}>
                <th scope="row" className="px-5 py-3 text-left font-medium text-ink">{row.label}</th>
                {row.cells.map((c, i) => (
                  <td key={variants[i]} className="px-4 py-3" title={c.method}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tabular-nums text-ink">{formatValue(c.value, def.format)}</span>
                      {c.lift !== undefined && <LiftBadge lift={c.lift} higherIsBetter={def.higherIsBetter} neutral={def.aggregation.kind === "sum"} />}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
