import { periodDays, type TestSummary } from "@/lib/analysis";
import { formatDate, formatPValue, formatValue } from "@/lib/format";
import type { Comparison, ComparisonCell } from "@/lib/view-model";
import { Badge, cx } from "./ui";

interface Props {
  test: TestSummary;
  baseline: string;
  comparison: Comparison;
  marketLabel: string;
  /** First and last date of the reporting periods included in the results. */
  coverage: { from: string; to: string };
  /** Periods that overlap the chosen range but were left out because they extend past it. */
  leftOut: number;
}

const pct = (x: number) => `${(Math.abs(x) * 100).toFixed(2)}%`;
const signedPct = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${pct(x)}`;
/** Axis ticks: whole percentages where possible ("+25%", "−12.5%"). */
const tickLabel = (t: number) => {
  if (t === 0) return "0";
  const v = Math.round(Math.abs(t) * 1000) / 10;
  return `${t > 0 ? "+" : "−"}${v}%`;
};
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** Plain-language answer to "did a variant win, and is it real?" */
function verdict(cells: ComparisonCell[], baseline: string): { headline: string; detail: string } {
  const winners = cells.filter((c) => c.significance?.significant && (c.lift ?? 0) > 0);
  const losers = cells.filter((c) => c.significance?.significant && (c.lift ?? 0) < 0);
  const phrase = (cs: ComparisonCell[], dir: "better" | "worse") =>
    cs.length === 1
      ? `${cs[0].variant} converts ${pct(cs[0].lift!)} ${dir} than ${baseline}`
      : `${list(cs.map((c) => `${c.variant} (${signedPct(c.lift!)})`))} convert ${dir} than ${baseline}`;

  if (winners.length || losers.length) {
    const parts = [winners.length ? phrase(winners, "better") : "", losers.length ? phrase(losers, "worse") : ""].filter(Boolean);
    const n = winners.length + losers.length;
    return {
      headline: `${parts.join(", while ")}.`,
      detail: `${n === 1 ? "The difference is" : "Each difference is"} statistically significant at 95% confidence.`,
    };
  }

  const leader = [...cells].filter((c) => c.lift !== null).sort((a, b) => (b.lift ?? 0) - (a.lift ?? 0))[0];
  return {
    headline: `No variant converts significantly differently from ${baseline} yet.`,
    detail: leader
      ? `${leader.variant} is at ${signedPct(leader.lift!)}, but its interval still includes zero, so the gap could be chance.`
      : "",
  };
}

/** Round the axis out to a readable step so ticks land on clean numbers. */
function niceMax(v: number): number {
  const steps = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10];
  return steps.find((s) => s >= v) ?? Math.ceil(v);
}

export function VerdictHero({ test, baseline, comparison, marketLabel, coverage, leftOut }: Props) {
  const cr = comparison.rows.find((r) => r.def.key === "conversion_rate");
  const purchases = comparison.rows.find((r) => r.def.key === "purchases");
  const challengers = (cr?.cells ?? []).filter((c) => !c.isBaseline);
  const base = cr?.cells.find((c) => c.isBaseline);
  const basePurchases = purchases?.cells.find((c) => c.isBaseline)?.value ?? null;
  const baseSessions = comparison.sessionsByVariant[baseline] ?? null;
  const { srm } = comparison;
  const isExample = /example/i.test(test.datasetLabel);

  const v = challengers.length ? verdict(challengers, baseline) : { headline: "Choose at least one variant to compare.", detail: "" };
  const bounds = challengers.flatMap((c) => (c.interval ? [Math.abs(c.interval.low), Math.abs(c.interval.high)] : []));
  const max = niceMax(Math.max(0.05, ...bounds));
  const pos = (x: number) => `${50 + (Math.max(-max, Math.min(max, x)) / max) * 50}%`;
  const ticks = [-max, -max / 2, 0, max / 2, max];

  return (
    <section aria-labelledby="verdict" className="pb-2 pt-2">
      <p className="text-sm text-muted">{test.name}</p>

      <h2 id="verdict" className="display mt-2 max-w-[30ch] text-ink">{v.headline}</h2>
      {v.detail && <p className="mt-3 max-w-prose text-base text-muted">{v.detail}</p>}

      <ul className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
        <li>
          {formatDate(coverage.from)} to {formatDate(coverage.to)} ({periodDays(coverage.from, coverage.to)} days)
        </li>
        {leftOut > 0 && (
          <li>
            <Badge tone="warn" title="Only whole reporting periods are counted, so no figures are estimated for part of a period.">
              {leftOut === 1 ? "1 period runs past the range and is left out" : `${leftOut} periods run past the range and are left out`}
            </Badge>
          </li>
        )}
        <li>{marketLabel}</li>
        {srm && (
          <li>
            <Badge tone={srm.mismatch ? "warn" : "good"} title={`Chi-square test against an equal split: χ² = ${srm.chiSquare.toFixed(2)}, p = ${formatPValue(srm.pValue)}`}>
              {srm.mismatch ? "Traffic split is uneven, check the setup" : "Traffic split is even"}
            </Badge>
          </li>
        )}
        {isExample && (
          <li>
            <Badge tone="warn" title={test.datasetLabel}>Example data, not real customers</Badge>
          </li>
        )}
      </ul>

      {cr && challengers.length > 0 && (
        <figure className="mt-8 rounded-xl border border-line bg-surface px-5 pb-4 pt-5">
          <figcaption className="max-w-prose">
            <span className="text-base font-semibold text-ink">Change in conversion rate compared with {baseline}</span>
            <span className="mt-1 block text-sm text-muted">
              {base && basePurchases !== null && baseSessions
                ? `${baseline} converts at ${formatValue(base.value, "rate")} (${formatValue(basePurchases, "integer")} purchases from ${formatValue(baseSessions, "integer")} sessions). `
                : ""}
              Each bar is the 95% confidence interval. A bar that crosses zero is not yet a reliable difference.
            </span>
          </figcaption>

          <div className="mt-5 space-y-3">
            {challengers.map((c) => {
              const ci = c.interval;
              const tone = !ci ? "neutral" : ci.low > 0 ? "good" : ci.high < 0 ? "bad" : "neutral";
              return (
                <div key={c.variant} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 sm:grid-cols-[10rem_1fr_10rem]">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{c.variant}</p>
                    <p className="text-xs text-muted">{formatValue(c.value, "rate")} conversion</p>
                  </div>

                  <div className="order-3 col-span-2 sm:order-none sm:col-span-1">
                    <svg
                      role="img"
                      aria-label={ci ? `${c.variant}: lift ${signedPct(ci.lift)}, 95% interval ${signedPct(ci.low)} to ${signedPct(ci.high)}` : `${c.variant}: no interval`}
                      className="block h-8 w-full overflow-visible"
                    >
                      {ticks.map((t) => (
                        <line key={t} x1={pos(t)} x2={pos(t)} y1="2" y2="30" className={t === 0 ? "stroke-ink" : "stroke-line"} strokeWidth={t === 0 ? 1.5 : 1} />
                      ))}
                      {ci && (
                        <>
                          <rect
                            x={pos(ci.low)}
                            y="11"
                            height="10"
                            rx="5"
                            width={`${((Math.min(ci.high, max) - Math.max(ci.low, -max)) / max) * 50}%`}
                            className={cx(tone === "good" ? "fill-good/25" : tone === "bad" ? "fill-bad/25" : "fill-neutral/30")}
                          />
                          <circle cx={pos(ci.lift)} cy="16" r="5" className={cx("stroke-surface", tone === "good" ? "fill-good" : tone === "bad" ? "fill-bad" : "fill-neutral")} strokeWidth="2" />
                        </>
                      )}
                    </svg>
                  </div>

                  <div className="order-2 text-right sm:order-none sm:text-left">
                    <p className={cx("text-base font-semibold", tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : "text-ink")}>
                      {c.lift === null ? "—" : signedPct(c.lift)}
                    </p>
                    <p className="text-xs text-muted">
                      {c.significance ? `${c.significance.significant ? "Significant" : "Not significant"}, p = ${formatPValue(c.significance.pValue)}` : "Not enough data"}
                    </p>
                  </div>
                </div>
              );
            })}

            <div className="grid grid-cols-1 sm:grid-cols-[10rem_1fr_10rem] sm:gap-x-4" aria-hidden="true">
              <div className="hidden sm:block" />
              <div className="relative h-5 text-xs text-muted">
                {ticks.map((t, i) => (
                  <span
                    key={t}
                    className={cx("absolute top-0", i === 0 ? "translate-x-0" : i === ticks.length - 1 ? "-translate-x-full" : "-translate-x-1/2")}
                    style={{ left: pos(t) }}
                  >
                    {tickLabel(t)}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </figure>
      )}
    </section>
  );
}
