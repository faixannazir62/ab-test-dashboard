import {
  computeMetric,
  parseSegmentId,
  periodDays,
  relativeLift,
  twoProportionZTest,
  type DataIndex,
  type LiftInterval,
} from "./analysis";
import type { MetricDefinition } from "./types";
import type { Comparison, ComparisonCell } from "./view-model";

/**
 * The decision summary: what to do, what it is worth, what else it moves and
 * whether it holds in every market. Everything is derived from the same index
 * and Comparison as the table, so the numbers always agree.
 */

export type DecisionStatus = "ship" | "keep" | "unclear";

export interface SideEffect {
  def: MetricDefinition;
  reference: number | null;
  challenger: number | null;
  lift: number | null;
  /** No significance test exists for these, so "worse" means "watch", not "failed". */
  direction: "better" | "same" | "worse" | "unknown";
}

export interface MarketResult {
  market: string;
  reference: number | null; // conversion rate
  challenger: number | null;
  lift: number | null;
  pValue: number | null;
  outcome: "better" | "worse" | "unclear" | "unknown";
}

export interface RevenueImpact {
  referenceRpv: number;
  challengerRpv: number;
  rpvLift: number | null;
  /** Every visitor in the selected markets, across all of the test's variants. */
  sessions: number;
  days: number;
  /** Extra revenue had every visitor seen the challenger instead of the reference. */
  duringTest: number;
  per30Days: number;
}

export interface Decision {
  status: DecisionStatus;
  /** The variant the decision is about (the winner, or the leading / least-bad challenger). */
  challenger: string;
  /** The variant it is compared with: always the chosen baseline. */
  reference: string;
  conversionLift: number | null;
  interval: LiftInterval | null;
  pValue: number | null;
  revenue: RevenueImpact | null;
  sideEffects: SideEffect[];
  markets: MarketResult[];
}

const HEADLINE_KEYS = new Set(["conversion_rate", "revenue_per_visitor"]);

/** Highest conversion rate first. */
const byRateDesc = (a: ComparisonCell, b: ComparisonCell) => (b.value ?? -Infinity) - (a.value ?? -Infinity);

function pickChallenger(cells: ComparisonCell[]): { status: DecisionStatus; cell: ComparisonCell } | null {
  const challengers = cells.filter((c) => !c.isBaseline && c.value !== null);
  if (!challengers.length) return null;
  const winners = challengers.filter((c) => c.significance?.significant && (c.lift ?? 0) > 0).sort(byRateDesc);
  if (winners.length) return { status: "ship", cell: winners[0] };
  const best = [...challengers].sort(byRateDesc)[0];
  const allWorse = challengers.every((c) => c.significance?.significant && (c.lift ?? 0) < 0);
  return { status: allWorse ? "keep" : "unclear", cell: best };
}

function directionOf(lift: number | null, higherIsBetter: boolean): SideEffect["direction"] {
  if (lift === null) return "unknown";
  if (Math.abs(lift) < 0.00005) return "same";
  return (higherIsBetter ? lift > 0 : lift < 0) ? "better" : "worse";
}

export function buildDecision(
  index: DataIndex,
  testId: string,
  allVariants: string[],
  segments: string[],
  comparison: Comparison,
  baseline: string,
  defs: MetricDefinition[],
  labelOf: (k: string) => string,
): Decision | null {
  const crRow = comparison.rows.find((r) => r.def.key === "conversion_rate");
  if (!crRow || !segments.length) return null;
  const pick = pickChallenger(crRow.cells);
  if (!pick) return null;
  const challenger = pick.cell.variant;

  const def = (key: string) => defs.find((d) => d.key === key);
  const value = (variant: string, d: MetricDefinition | undefined, segs: string[]) =>
    d ? computeMetric(index, testId, variant, segs, d, labelOf).value : null;
  const cellOf = (key: string, variant: string) =>
    comparison.rows.find((r) => r.def.key === key)?.cells.find((c) => c.variant === variant);

  // Revenue: the revenue-per-visitor gap applied to all traffic in the selected markets.
  let revenue: RevenueImpact | null = null;
  const refRpv = cellOf("revenue_per_visitor", baseline)?.value ?? null;
  const chalRpv = cellOf("revenue_per_visitor", challenger)?.value ?? null;
  const sessionsDef = def("sessions");
  const traffic = allVariants.map((v) => value(v, sessionsDef, segments));
  if (refRpv !== null && chalRpv !== null && traffic.every((s): s is number => s !== null)) {
    const parsed = segments.map(parseSegmentId);
    const start = parsed.map((s) => s.start).sort()[0];
    const end = parsed.map((s) => s.end).sort().at(-1)!;
    const days = periodDays(start, end);
    const sessions = traffic.reduce((a, b) => a + b, 0);
    const duringTest = (chalRpv - refRpv) * sessions;
    revenue = {
      referenceRpv: refRpv,
      challengerRpv: chalRpv,
      rpvLift: relativeLift(chalRpv, refRpv),
      sessions,
      days,
      duringTest,
      per30Days: days > 0 ? (duringTest / days) * 30 : 0,
    };
  }

  // Side effects: every other rate or average (new metrics in the data appear here too).
  const sideEffects: SideEffect[] = comparison.rows
    .filter((r) => !r.isVolume && !HEADLINE_KEYS.has(r.def.key) && r.cells.some((c) => c.value !== null))
    .map((r) => {
      const ref = r.cells.find((c) => c.variant === baseline)?.value ?? null;
      const chal = r.cells.find((c) => c.variant === challenger);
      const lift = chal?.lift ?? null;
      return { def: r.def, reference: ref, challenger: chal?.value ?? null, lift, direction: directionOf(lift, r.def.higherIsBetter) };
    });

  // Markets: conversion rate and a significance test in each one.
  const purchasesDef = def("purchases");
  const markets = [...new Set(segments.map((s) => parseSegmentId(s).market))].map((market): MarketResult => {
    const segs = segments.filter((s) => parseSegmentId(s).market === market);
    const reference = value(baseline, crRow.def, segs);
    const chal = value(challenger, crRow.def, segs);
    const lift = relativeLift(chal, reference);
    const n1 = value(baseline, sessionsDef, segs);
    const x1 = value(baseline, purchasesDef, segs);
    const n2 = value(challenger, sessionsDef, segs);
    const x2 = value(challenger, purchasesDef, segs);
    const test = n1 && n2 && x1 !== null && x2 !== null ? twoProportionZTest(x1, n1, x2, n2) : null;
    const outcome: MarketResult["outcome"] =
      lift === null ? "unknown" : test?.significant ? (lift > 0 ? "better" : "worse") : "unclear";
    return { market, reference, challenger: chal, lift, pValue: test?.pValue ?? null, outcome };
  });

  return {
    status: pick.status,
    challenger,
    reference: baseline,
    conversionLift: pick.cell.lift,
    interval: pick.cell.interval ?? null,
    pValue: pick.cell.significance?.pValue ?? null,
    revenue,
    sideEffects,
    markets,
  };
}
