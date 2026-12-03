import { computeMetric, liftConfidenceInterval, relativeLift, twoProportionZTest, type DataIndex, type LiftInterval, type ProportionTest } from "./analysis";
import type { MetricDefinition } from "./types";

/**
 * The metric the result is judged on: conversion rate (purchases ÷ sessions).
 * It is a share of visitors, so a two-proportion z-test applies. Kept as a
 * small description so the verdict, cards and market results all name it.
 */
export interface Goal {
  key: string;
  /** Sentence case, for labels: "Conversion rate". */
  label: string;
  /** Lower case, for sentences: "has a higher conversion rate". */
  noun: string;
  numerator: string;
  denominator: string;
}

export const CONVERSION: Goal = { key: "conversion_rate", label: "Conversion rate", noun: "conversion rate", numerator: "purchases", denominator: "sessions" };

export interface GoalCell {
  variant: string;
  /** The rate: numerator ÷ denominator, summed across the selected markets. */
  value: number | null;
  /** Absolute difference vs the baseline rate (e.g. 0.0042 = +0.42 pp). */
  delta: number | null;
  lift: number | null;
  isBaseline: boolean;
  significance: ProportionTest | null;
  interval: LiftInterval | null;
}

type LabelOf = (k: string) => string;

function counts(index: DataIndex, testId: string, variant: string, segments: string[], goal: Goal, defs: MetricDefinition[], labelOf: LabelOf) {
  const get = (key: string) => {
    const def = defs.find((d) => d.key === key);
    return def ? computeMetric(index, testId, variant, segments, def, labelOf).value : null;
  };
  return { x: get(goal.numerator), n: get(goal.denominator) };
}

/** Each variant's rate for the goal, with a z-test and 95% interval against the baseline. */
export function goalCells(
  index: DataIndex,
  testId: string,
  variants: string[],
  segments: string[],
  baseline: string,
  goal: Goal,
  defs: MetricDefinition[],
  labelOf: LabelOf,
): GoalCell[] {
  const c = Object.fromEntries(variants.map((v) => [v, counts(index, testId, v, segments, goal, defs, labelOf)]));
  const rate = (v: string) => (c[v] && c[v].x !== null && c[v].n ? c[v].x! / c[v].n! : null);
  const base = rate(baseline);
  const b = c[baseline];
  return variants.map((v) => {
    const isBaseline = v === baseline;
    const value = rate(v);
    const ok = !isBaseline && b?.x != null && !!b?.n && c[v]?.x != null && !!c[v]?.n;
    return {
      variant: v,
      value,
      delta: isBaseline || value === null || base === null ? null : value - base,
      lift: isBaseline ? null : relativeLift(value, base),
      isBaseline,
      significance: ok ? twoProportionZTest(b.x!, b.n!, c[v].x!, c[v].n!) : null,
      interval: ok ? liftConfidenceInterval(b.x!, b.n!, c[v].x!, c[v].n!) : null,
    };
  });
}

const pct = (x: number) => `${(Math.abs(x) * 100).toFixed(2)}%`;
const signedPct = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${pct(x)}`;
const pp = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${(Math.abs(x) * 100).toFixed(2)} pp`;
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

export interface Verdict {
  headline: string;
  /** The actual rates behind the headline, e.g. "Conversion rate: Control 3.86%, V2-FAQ 4.34% (+0.47 pp)." */
  rates: string;
  /** Whether the result can be trusted. */
  detail: string;
}

/**
 * Plain-language answer to "did a variant win on this metric, and is it real?".
 * The headline always names the metric, so "better" is never ambiguous.
 */
export function buildVerdict(cells: GoalCell[], baseline: string, goal: Goal): Verdict {
  const challengers = cells.filter((c) => !c.isBaseline);
  const base = cells.find((c) => c.isBaseline);
  const rates =
    base?.value != null
      ? `${goal.label}: ${[base, ...challengers]
          .filter((c) => c.value !== null)
          .map((c) => `${c.variant} ${pct(c.value!)}${c.delta !== null ? ` (${pp(c.delta)})` : ""}`)
          .join(", ")}.`
      : "";
  if (!challengers.length) return { headline: "Choose at least one variant to compare.", rates, detail: "" };

  const winners = challengers.filter((c) => c.significance?.significant && (c.lift ?? 0) > 0);
  const losers = challengers.filter((c) => c.significance?.significant && (c.lift ?? 0) < 0);
  const phrase = (cs: GoalCell[], dir: "higher" | "lower") =>
    cs.length === 1
      ? `${cs[0].variant} has a ${pct(cs[0].lift!)} ${dir} ${goal.noun} than ${baseline}`
      : `${list(cs.map((c) => `${c.variant} (${signedPct(c.lift!)})`))} have a ${dir} ${goal.noun} than ${baseline}`;

  if (winners.length || losers.length) {
    const parts = [winners.length ? phrase(winners, "higher") : "", losers.length ? phrase(losers, "lower") : ""].filter(Boolean);
    const n = winners.length + losers.length;
    return { headline: `${parts.join(", while ")}.`, rates, detail: `${n === 1 ? "The difference is" : "Each difference is"} statistically significant at 95% confidence.` };
  }

  const leader = challengers.filter((c) => c.lift !== null).sort((a, b) => (b.lift ?? 0) - (a.lift ?? 0))[0];
  return {
    headline: `No variant has a significantly different ${goal.noun} from ${baseline} yet.`,
    rates,
    detail: leader ? `${leader.variant} is at ${signedPct(leader.lift!)}, but its interval still includes zero, so the gap could be chance.` : "",
  };
}
