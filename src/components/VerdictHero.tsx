import { periodDays, type TestSummary } from "@/lib/analysis";
import { formatDate, formatPValue } from "@/lib/format";
import type { Comparison, ComparisonCell } from "@/lib/view-model";
import { Badge } from "./ui";

interface Props {
  test: TestSummary;
  baseline: string;
  comparison: Comparison;
  marketLabel: string;
}

const pct = (x: number) => `${(Math.abs(x) * 100).toFixed(2)}%`;
const signedPct = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${pct(x)}`;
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

export function VerdictHero({ test, baseline, comparison, marketLabel }: Props) {
  const cr = comparison.rows.find((r) => r.def.key === "conversion_rate");
  const challengers = (cr?.cells ?? []).filter((c) => !c.isBaseline);
  const { srm } = comparison;
  const isExample = /example/i.test(test.datasetLabel);

  const v = !cr
    ? { headline: "No conversion rate in this data.", detail: "Add sessions and purchases for each variant to get a winner and a significance test." }
    : challengers.length
      ? verdict(challengers, baseline)
      : { headline: "Choose at least one variant to compare.", detail: "" };

  return (
    <section aria-labelledby="verdict" className="pb-2 pt-2">
      <p className="text-sm text-muted">{test.name}</p>

      <h2 id="verdict" className="display mt-2 max-w-[30ch] text-ink">{v.headline}</h2>
      {v.detail && <p className="mt-3 max-w-prose text-base text-muted">{v.detail}</p>}

      <ul className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
        <li>
          {formatDate(test.periodStart)} to {formatDate(test.periodEnd)} ({periodDays(test.periodStart, test.periodEnd)} days)
        </li>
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

    </section>
  );
}
