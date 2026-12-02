import type { CellValue, DataRow, MetricDefinition, ParseIssue } from "./types";

/**
 * A segment is one market over one reporting period. Data can hold many
 * periods per test (e.g. weekly rows); the date and market filters pick a set
 * of segments, and every metric is combined across them with its own rule.
 */
export interface Segment {
  id: string;
  market: string;
  start: string; // ISO date, inclusive
  end: string; // ISO date, inclusive
}

export interface TestSummary {
  id: string;
  name: string;
  /** Earliest start and latest end across all of the test's rows. */
  periodStart: string;
  periodEnd: string;
  /** Baseline ("Control") first, then variants in file order. */
  variants: string[];
  markets: string[];
  /** Every market × period in the data, sorted by date then market. */
  segments: Segment[];
  datasetLabel: string;
}

export function segmentId(market: string, start: string, end: string): string {
  return `${market}|${start}|${end}`;
}

export function parseSegmentId(id: string): Segment {
  const [market, start, end] = id.split("|");
  return { id, market, start, end };
}

/** Index: test → variant → segment id → metric → value */
export type DataIndex = Map<string, Map<string, Map<string, Map<string, number>>>>;

export function buildIndex(rows: DataRow[]): DataIndex {
  const idx: DataIndex = new Map();
  for (const r of rows) {
    let t = idx.get(r.testId);
    if (!t) idx.set(r.testId, (t = new Map()));
    let v = t.get(r.variant);
    if (!v) t.set(r.variant, (v = new Map()));
    const sid = segmentId(r.market, r.periodStart, r.periodEnd);
    let m = v.get(sid);
    if (!m) v.set(sid, (m = new Map()));
    m.set(r.metric, r.value);
  }
  return idx;
}

export function isControl(variant: string): boolean {
  return /^(control|baseline|original|a)$/i.test(variant.trim());
}

export function listTests(rows: DataRow[]): TestSummary[] {
  const tests = new Map<string, TestSummary & { segIds: Set<string> }>();
  for (const r of rows) {
    let t = tests.get(r.testId);
    if (!t) {
      t = {
        id: r.testId,
        name: r.testName,
        periodStart: r.periodStart,
        periodEnd: r.periodEnd,
        variants: [],
        markets: [],
        segments: [],
        segIds: new Set(),
        datasetLabel: r.datasetLabel,
      };
      tests.set(r.testId, t);
    }
    if (r.periodStart < t.periodStart) t.periodStart = r.periodStart;
    if (r.periodEnd > t.periodEnd) t.periodEnd = r.periodEnd;
    if (!t.variants.includes(r.variant)) t.variants.push(r.variant);
    if (!t.markets.includes(r.market)) t.markets.push(r.market);
    const sid = segmentId(r.market, r.periodStart, r.periodEnd);
    if (!t.segIds.has(sid)) {
      t.segIds.add(sid);
      t.segments.push({ id: sid, market: r.market, start: r.periodStart, end: r.periodEnd });
    }
  }
  return [...tests.values()].map(({ segIds: _unused, ...t }) => {
    void _unused;
    const ctrl = t.variants.findIndex(isControl);
    if (ctrl > 0) t.variants.unshift(...t.variants.splice(ctrl, 1));
    const marketOrder = (m: string) => t.markets.indexOf(m);
    t.segments.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || marketOrder(a.market) - marketOrder(b.market));
    return t;
  });
}

/** Inclusive number of days in a period. */
export function periodDays(start: string, end: string): number {
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/** Segment ids for the chosen markets whose whole period lies inside [from, to]. */
export function selectSegments(test: TestSummary, markets: string[], from: string, to: string): string[] {
  return test.segments.filter((s) => markets.includes(s.market) && s.start >= from && s.end <= to).map((s) => s.id);
}

/** Segments that overlap [from, to] but are not wholly inside it (so they are left out). */
export function partlyOutside(test: TestSummary, markets: string[], from: string, to: string): Segment[] {
  return test.segments.filter((s) => markets.includes(s.market) && s.start <= to && s.end >= from && !(s.start >= from && s.end <= to));
}

type SegmentValues = Map<string, Map<string, number>>; // segment id → metric → value

/** "3 markets" or "2 markets over 4 periods" — used in calculation notes. */
function describeSegments(ids: string[]): string {
  const segs = ids.map(parseSegmentId);
  const markets = new Set(segs.map((s) => s.market)).size;
  const periods = new Set(segs.map((s) => `${s.start}|${s.end}`)).size;
  const m = `${markets} market${markets === 1 ? "" : "s"}`;
  return periods > 1 ? `${m} over ${periods} periods` : m;
}

function labelSegments(ids: string[], all: string[]): string {
  const multiPeriod = new Set(all.map((id) => id.split("|").slice(1).join("|"))).size > 1;
  return ids
    .map(parseSegmentId)
    .map((s) => (multiPeriod ? `${s.market} ${s.start} to ${s.end}` : s.market))
    .join(", ");
}

function sumOf(segments: string[], data: SegmentValues, metric: string): { total: number; missing: string[] } {
  let total = 0;
  const missing: string[] = [];
  for (const s of segments) {
    const v = data.get(s)?.get(metric);
    if (v === undefined) missing.push(s);
    else total += v;
  }
  return { total, missing };
}

/**
 * Compute one metric for one variant across the selected segments (markets ×
 * periods), following the metric's aggregation rule. Rates are never summed
 * or naively averaged: ratio metrics are recalculated from their components
 * and per-order / per-session rates are weighted by their base.
 */
export function computeMetric(
  index: DataIndex,
  testId: string,
  variant: string,
  segments: string[],
  def: MetricDefinition,
  labelOf: (k: string) => string,
): CellValue {
  const data: SegmentValues = index.get(testId)?.get(variant) ?? new Map();
  const reportedIn = segments.filter((s) => data.get(s)?.has(def.key));
  const agg = def.aggregation;

  if (!segments.length) return { value: null, method: "No data in the selected dates and markets" };

  if (agg.kind === "ratio") {
    const num = sumOf(segments, data, agg.numerator);
    const den = sumOf(segments, data, agg.denominator);
    if (!num.missing.length && !den.missing.length && den.total > 0) {
      return {
        value: num.total / den.total,
        method: `${labelOf(agg.numerator)} ÷ ${labelOf(agg.denominator)} = ${fmtRaw(num.total)} ÷ ${fmtRaw(den.total)}`,
      };
    }
    // Components unavailable: fall back to the reported values, blended by sessions.
    return weightedMean(segments, data, def.key, "sessions", labelOf, "Components missing; ");
  }

  if (!reportedIn.length) return { value: null, method: "Not reported for this selection" };

  if (agg.kind === "sum") {
    const { total, missing } = sumOf(segments, data, def.key);
    const note = segments.length > 1 ? `Sum across ${describeSegments(reportedIn)}` : "Reported value";
    return {
      value: total,
      method: missing.length ? `${note}; not reported for ${labelSegments(missing, segments)}` : note,
    };
  }

  return weightedMean(segments, data, def.key, agg.weight, labelOf, "");
}

function weightedMean(
  segments: string[],
  data: SegmentValues,
  metric: string,
  weight: string,
  labelOf: (k: string) => string,
  prefix: string,
): CellValue {
  const present = segments.filter((s) => data.get(s)?.has(metric));
  if (!present.length) return { value: null, method: "Not reported for this selection" };
  if (present.length === 1 && segments.length === 1) {
    return { value: data.get(present[0])!.get(metric)!, method: `${prefix}Reported value` };
  }
  const missing = segments.filter((s) => !present.includes(s));
  const missingNote = missing.length ? `; not reported for ${labelSegments(missing, segments)}` : "";

  let num = 0;
  let den = 0;
  const withWeight = present.filter((s) => data.get(s)!.has(weight));
  if (withWeight.length === present.length) {
    for (const s of present) {
      const w = data.get(s)!.get(weight)!;
      num += data.get(s)!.get(metric)! * w;
      den += w;
    }
    if (den > 0) {
      return {
        value: num / den,
        method: `${prefix}Weighted by ${labelOf(weight).toLowerCase()} across ${describeSegments(present)}${missingNote}`,
      };
    }
  }
  // No usable weights: simple mean, clearly labelled.
  for (const s of present) num += data.get(s)!.get(metric)!;
  return { value: num / present.length, method: `${prefix}Simple average of ${describeSegments(present)} (no weights)${missingNote}` };
}

function fmtRaw(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/** Relative lift of `value` over `baseline`; null when undefined. */
export function relativeLift(value: number | null, baseline: number | null): number | null {
  if (value === null || baseline === null || baseline === 0) return null;
  return (value - baseline) / baseline;
}

/* ------------------------------------------------------------------ */
/* Statistics                                                          */
/* ------------------------------------------------------------------ */

/** Standard normal CDF (Abramowitz & Stegun 7.1.26 erf approximation, |err| < 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

export interface ProportionTest {
  z: number;
  pValue: number;
  significant: boolean; // at 95% (two-sided)
}

/** Two-sided, pooled two-proportion z-test (e.g. conversions / sessions). */
export function twoProportionZTest(x1: number, n1: number, x2: number, n2: number): ProportionTest | null {
  if (n1 <= 0 || n2 <= 0) return null;
  const p = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  if (!(se > 0)) return null;
  const z = (x2 / n2 - x1 / n1) / se;
  const pValue = 2 * (1 - normalCdf(Math.abs(z)));
  return { z, pValue, significant: pValue < 0.05 };
}

export interface LiftInterval {
  lift: number; // relative change vs baseline rate
  low: number; // lower bound of the 95% interval (relative)
  high: number; // upper bound of the 95% interval (relative)
}

/**
 * 95% confidence interval for the relative lift of rate 2 over rate 1.
 * Uses the unpooled (Wald) standard error of the absolute difference,
 * scaled by the baseline rate.
 */
export function liftConfidenceInterval(x1: number, n1: number, x2: number, n2: number, z = 1.959964): LiftInterval | null {
  if (n1 <= 0 || n2 <= 0) return null;
  const p1 = x1 / n1;
  const p2 = x2 / n2;
  if (!(p1 > 0)) return null;
  const se = Math.sqrt((p1 * (1 - p1)) / n1 + (p2 * (1 - p2)) / n2);
  const diff = p2 - p1;
  return { lift: diff / p1, low: (diff - z * se) / p1, high: (diff + z * se) / p1 };
}

/** Regularized upper incomplete gamma Q(a, x) (Numerical Recipes gammq). */
function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  const gln = logGamma(a);
  if (x < a + 1) {
    let sum = 1 / a;
    let del = sum;
    let ap = a;
    for (let n = 0; n < 500; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-14) break;
    }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - gln);
  }
  let b = x + 1 - a;
  let c = 1 / 1e-300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.exp(-x + a * Math.log(x) - gln) * h;
}

function logGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.000000000190015;
  for (const ci of c) ser += ci / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

export interface SrmResult {
  chiSquare: number;
  pValue: number;
  mismatch: boolean; // p < 0.01 → traffic split is suspicious
}

/** Sample-ratio-mismatch check assuming an equal traffic split between variants. */
export function sampleRatioMismatch(sessions: number[]): SrmResult | null {
  if (sessions.length < 2 || sessions.some((s) => !(s > 0))) return null;
  const total = sessions.reduce((a, b) => a + b, 0);
  const expected = total / sessions.length;
  const chiSquare = sessions.reduce((acc, s) => acc + (s - expected) ** 2 / expected, 0);
  const pValue = gammaQ((sessions.length - 1) / 2, chiSquare / 2);
  return { chiSquare, pValue, mismatch: pValue < 0.01 };
}

/* ------------------------------------------------------------------ */
/* Data-quality checks                                                 */
/* ------------------------------------------------------------------ */

export interface QualityIssue extends ParseIssue {
  severity: "warning" | "info";
}

/**
 * Cross-check the reported values against each other:
 * - reported ratio metrics vs. recalculation from their components
 * - funnel ordering (sessions ≥ add to cart ≥ checkout ≥ purchases)
 * - metrics reported for some variant/market/period combinations but not others
 */
export function qualityChecks(index: DataIndex, defs: MetricDefinition[]): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const allMetrics = defs.map((d) => d.key);

  for (const [testId, variants] of index) {
    for (const [variant, segments] of variants) {
      for (const [sid, metrics] of segments) {
        const seg = parseSegmentId(sid);
        const where = `${testId} / ${variant} / ${seg.market} (${seg.start} to ${seg.end})`;

        for (const def of defs) {
          if (def.aggregation.kind !== "ratio") continue;
          const reported = metrics.get(def.key);
          const num = metrics.get(def.aggregation.numerator);
          const den = metrics.get(def.aggregation.denominator);
          if (reported === undefined || num === undefined || den === undefined || den === 0) continue;
          const calc = num / den;
          const absDiff = Math.abs(reported - calc);
          // Allow for the rounding of the reported figure (≤ 0.1% relative or 0.00005 absolute).
          if (absDiff > 0.00005 && absDiff / Math.abs(calc || 1) > 0.001) {
            issues.push({
              line: 0,
              severity: "warning",
              message: `${where}: reported ${def.key} ${reported} differs from recalculated ${calc.toFixed(6)}. The dashboard shows the recalculated value.`,
            });
          }
        }

        const chain = ["sessions", "add_to_cart", "checkout_started", "purchases"];
        for (let i = 1; i < chain.length; i++) {
          const upper = metrics.get(chain[i - 1]);
          const lower = metrics.get(chain[i]);
          if (upper !== undefined && lower !== undefined && lower > upper) {
            issues.push({ line: 0, severity: "warning", message: `${where}: ${chain[i]} (${lower}) exceeds ${chain[i - 1]} (${upper}).` });
          }
        }

        const testMetrics = new Set<string>();
        for (const ms of variants.values()) for (const mm of ms.values()) for (const k of mm.keys()) testMetrics.add(k);
        const missing = allMetrics.filter((k) => testMetrics.has(k) && !metrics.has(k));
        if (missing.length) {
          issues.push({ line: 0, severity: "info", message: `${where}: no value for ${missing.join(", ")}.` });
        }
      }
    }
  }
  return issues;
}
