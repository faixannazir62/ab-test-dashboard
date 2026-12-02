import {
  computeMetric,
  liftConfidenceInterval,
  relativeLift,
  sampleRatioMismatch,
  twoProportionZTest,
  type DataIndex,
  type LiftInterval,
  type ProportionTest,
  type SrmResult,
} from "./analysis";
import type { MetricDefinition } from "./types";

export interface ComparisonCell {
  variant: string;
  value: number | null;
  method: string;
  lift: number | null; // relative to baseline
  delta: number | null; // absolute difference vs baseline
  isBaseline: boolean;
  isBest: boolean;
  significance?: ProportionTest | null; // conversion rate only
  interval?: LiftInterval | null; // conversion rate only
}

export interface ComparisonRow {
  def: MetricDefinition;
  cells: ComparisonCell[];
  /** Volume metrics (sums) depend on traffic, so their lift is not colour-coded as good/bad. */
  isVolume: boolean;
}

export interface Comparison {
  rows: ComparisonRow[];
  srm: SrmResult | null;
  sessionsByVariant: Record<string, number | null>;
}

export function buildComparison(
  index: DataIndex,
  testId: string,
  segments: string[],
  variants: string[],
  baseline: string,
  defs: MetricDefinition[],
  labelOf: (k: string) => string,
): Comparison {
  const sessionsDef = defs.find((d) => d.key === "sessions");
  const purchasesDef = defs.find((d) => d.key === "purchases");
  const get = (variant: string, def: MetricDefinition | undefined) =>
    def ? computeMetric(index, testId, variant, segments, def, labelOf).value : null;

  const sessionsByVariant: Record<string, number | null> = {};
  for (const v of variants) sessionsByVariant[v] = get(v, sessionsDef);

  const rows: ComparisonRow[] = defs.map((def) => {
    const values = variants.map((v) => ({ variant: v, ...computeMetric(index, testId, v, segments, def, labelOf) }));
    const base = values.find((c) => c.variant === baseline)?.value ?? null;
    const isVolume = def.aggregation.kind === "sum";

    const comparable = values.filter((c) => c.value !== null).map((c) => c.value as number);
    const bestValue = comparable.length > 1 && !isVolume
      ? (def.higherIsBetter ? Math.max(...comparable) : Math.min(...comparable))
      : null;
    const uniqueBest = bestValue !== null && comparable.filter((v) => v === bestValue).length === 1;

    const cells: ComparisonCell[] = values.map((c) => {
      const isBaseline = c.variant === baseline;
      const cell: ComparisonCell = {
        variant: c.variant,
        value: c.value,
        method: c.method,
        lift: isBaseline ? null : relativeLift(c.value, base),
        delta: isBaseline || c.value === null || base === null ? null : c.value - base,
        isBaseline,
        isBest: uniqueBest && c.value === bestValue,
      };
      if (def.key === "conversion_rate" && !isBaseline) {
        const n1 = sessionsByVariant[baseline];
        const n2 = sessionsByVariant[c.variant];
        const x1 = get(baseline, purchasesDef);
        const x2 = get(c.variant, purchasesDef);
        const ok = n1 && n2 && x1 !== null && x2 !== null;
        cell.significance = ok ? twoProportionZTest(x1, n1, x2, n2) : null;
        cell.interval = ok ? liftConfidenceInterval(x1, n1, x2, n2) : null;
      }
      return cell;
    });

    return { def, cells, isVolume };
  });

  const sessions = variants.map((v) => sessionsByVariant[v]);
  const srm = sessions.every((s): s is number => s !== null) ? sampleRatioMismatch(sessions) : null;

  return { rows, srm, sessionsByVariant };
}

/* ------------------------------------------------------------------ */
/* Chart data                                                          */
/* ------------------------------------------------------------------ */

/**
 * Metrics whose change vs the baseline is meaningful on its own: rates and
 * averages. Totals (sums) are left out because they mostly reflect how much
 * traffic each variant got.
 */
export function liftRows(comparison: Comparison): ComparisonRow[] {
  return comparison.rows.filter((r) => !r.isVolume && r.cells.some((c) => !c.isBaseline && c.lift !== null));
}
