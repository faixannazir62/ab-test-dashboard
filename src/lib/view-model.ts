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

const FUNNEL_STEPS: Array<{ key: string; label: string }> = [
  { key: "add_to_cart", label: "Added to cart" },
  { key: "checkout_started", label: "Started checkout" },
  { key: "purchases", label: "Purchased" },
];

export interface FunnelStep {
  key: string;
  label: string;
  /** Label of the step before (sessions for the first step). */
  previousLabel: string;
  values: Array<{
    variant: string;
    count: number | null;
    /** count ÷ sessions */
    shareOfSessions: number | null;
    /** count ÷ the previous step's count */
    fromPrevious: number | null;
  }>;
}

/**
 * The purchase funnel as a share of sessions, so variants with different
 * traffic compare fairly. Uses the already-combined counts from the
 * comparison, so it always agrees with the table. Steps missing from the
 * data are skipped; fewer than two steps means there is no funnel to draw.
 */
export function funnelSteps(comparison: Comparison): FunnelStep[] {
  const rowOf = (key: string) => comparison.rows.find((r) => r.def.key === key);
  const sessions = rowOf("sessions");
  if (!sessions) return [];
  const present = FUNNEL_STEPS.filter((s) => rowOf(s.key));
  if (present.length < 2) return [];

  let previous: { label: string; row: ComparisonRow } = { label: "Sessions", row: sessions };
  return present.map((step) => {
    const row = rowOf(step.key)!;
    const prev = previous;
    previous = { label: step.label, row };
    return {
      key: step.key,
      label: step.label,
      previousLabel: prev.label,
      values: row.cells.map((c) => {
        const s = sessions.cells.find((x) => x.variant === c.variant)?.value ?? null;
        const p = prev.row.cells.find((x) => x.variant === c.variant)?.value ?? null;
        return {
          variant: c.variant,
          count: c.value,
          shareOfSessions: c.value !== null && s ? c.value / s : null,
          fromPrevious: c.value !== null && p ? c.value / p : null,
        };
      }),
    };
  });
}

/**
 * Metrics whose change vs the baseline is meaningful on its own: rates and
 * averages. Totals (sums) are left out because they mostly reflect how much
 * traffic each variant got.
 */
export function liftRows(comparison: Comparison): ComparisonRow[] {
  return comparison.rows.filter((r) => !r.isVolume && r.cells.some((c) => !c.isBaseline && c.lift !== null));
}
