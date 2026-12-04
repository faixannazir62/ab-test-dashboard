import { computeMetric, type DataIndex, type Segment } from "./analysis";
import type { MetricDefinition } from "./types";

/**
 * Data for the Result summary chart. Every number comes from computeMetric,
 * the same function the tables use, so the chart and the tables always agree.
 */

export interface ChartPoint {
  variant: string;
  /** Conversion rate, or null when the data has none. */
  rate: number | null;
  purchases: number | null;
  sessions: number | null;
}

export interface MarketGroup {
  label: string;
  /** The "All markets" group. */
  total: boolean;
  points: ChartPoint[];
}

export interface TimePoint {
  /** The last day the running total includes. */
  date: string;
  points: ChartPoint[];
}

type LabelOf = (k: string) => string;

function point(index: DataIndex, testId: string, variant: string, segs: string[], defs: MetricDefinition[], labelOf: LabelOf): ChartPoint {
  const value = (key: string) => {
    const def = defs.find((d) => d.key === key);
    return def && segs.length ? computeMetric(index, testId, variant, segs, def, labelOf).value : null;
  };
  return { variant, rate: value("conversion_rate"), purchases: value("purchases"), sessions: value("sessions") };
}

/**
 * Conversion rate per variant in each selected market. With several markets,
 * "All markets" is added last (the same figure as the tables above).
 */
export function conversionByMarket(
  index: DataIndex,
  testId: string,
  variants: string[],
  segments: Segment[],
  markets: string[],
  defs: MetricDefinition[],
  labelOf: LabelOf,
): MarketGroup[] {
  const ids = (ms: string[]) => segments.filter((s) => ms.includes(s.market)).map((s) => s.id);
  const groups = markets.map((m) => ({ label: m, total: false, segs: ids([m]) }));
  if (markets.length > 1) groups.push({ label: "All markets", total: true, segs: ids(markets) });
  return groups
    .filter((g) => g.segs.length)
    .map((g) => ({ label: g.label, total: g.total, points: variants.map((v) => point(index, testId, v, g.segs, defs, labelOf)) }));
}

/**
 * Running conversion rate per variant: at each date, everything from the first
 * day up to that date. Running totals settle as data comes in, so they show
 * when a result became stable; single days jump around too much to read.
 * Empty when the selection has only one reporting period.
 */
export function conversionOverTime(
  index: DataIndex,
  testId: string,
  variants: string[],
  segments: Segment[],
  markets: string[],
  defs: MetricDefinition[],
  labelOf: LabelOf,
): TimePoint[] {
  const inScope = segments.filter((s) => markets.includes(s.market));
  const dates = [...new Set(inScope.map((s) => s.end))].sort();
  if (dates.length < 2) return [];
  return dates.map((date) => {
    const segs = inScope.filter((s) => s.end <= date).map((s) => s.id);
    return { date, points: variants.map((v) => point(index, testId, v, segs, defs, labelOf)) };
  });
}
