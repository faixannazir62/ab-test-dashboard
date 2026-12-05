"use client";

import { useEffect, useState, type ReactNode } from "react";
import { periodDays, type SrmResult, type TestSummary } from "@/lib/analysis";
import type { DateRange } from "@/lib/date-range";
import type { Decision, MarketResult, SideEffect } from "@/lib/decision";
import { formatDate, formatLift, formatP, formatValue } from "@/lib/format";
import { CONVERSION, type Verdict } from "@/lib/goals";
import { TipLine, Tooltip } from "./Tooltip";
import { Badge, cx, LiftBadge, Panel, PanelHeader } from "./ui";

/**
 * The test result in one place: the verdict, then what a decision-maker needs
 * (what to do, what it is worth, what else it moves and whether it holds in
 * every market). Everything is judged on conversion rate.
 */

type Tone = "good" | "bad" | "warn" | "neutral";

const TILE: Record<Tone, string> = {
  good: "bg-good-soft text-good",
  bad: "bg-bad-soft text-bad",
  warn: "bg-warn-soft text-warn",
  neutral: "bg-neutral-soft text-ink",
};

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const signedMoney = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${money.format(Math.abs(x))}`;
const pct1 = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${(Math.abs(x) * 100).toFixed(1)}%`;
const count = new Intl.NumberFormat("en-US");

const OPEN_KEY = "ab-dashboard:result-open";

interface Props {
  test: TestSummary;
  marketLabel: string;
  /** The dates the selected range covers. */
  dates: DateRange;
  /** Under 14 days: shown, but flagged as an early read. */
  shortRange: boolean;
  srm: SrmResult | null;
  verdict: Verdict;
  decision: Decision | null;
  /** The conversion chart, or null when the data has no conversion rate. */
  chart: ReactNode;
  /** Visitors in the selection, the shown variants together. */
  sessions: number | null;
  /** How many variants are shown, out of how many in the test. */
  variantCount: { shown: number; total: number };
}

/**
 * One show/hide section, open by default. The choice is remembered in this
 * browser (a convenience only, so failures are ignored).
 */
export function ResultSection({ test, marketLabel, dates, shortRange, srm, verdict, decision, chart, sessions, variantCount }: Props) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    try {
      if (window.localStorage.getItem(OPEN_KEY) === "0") setOpen(false);
    } catch {
      /* storage unavailable: stay open */
    }
  }, []);
  function toggle() {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(OPEN_KEY, next ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  }

  return (
    // One white box: the header is the accordion's trigger row, the result opens inside it.
    <section aria-labelledby="result-title" className="rounded-xl border border-line bg-surface">
      {/* On wider screens the button stays on the right and a long description wraps beside it. */}
      <div className="flex flex-col items-start gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0 sm:flex-1">
          <h2 id="result-title" className="text-lg font-semibold text-ink">Result summary</h2>
          {/* Kept to 70% of the row on large screens, so long lines stay easy to read. */}
          <p className="mt-0.5 text-sm text-muted lg:max-w-[70%]">
            {test.name}. The winner is picked on {CONVERSION.noun} ({CONVERSION.numerator} ÷ {CONVERSION.denominator}); the other cards show what else changes.
          </p>
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls="result-body"
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-ink px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas"
        >
          {open ? "Hide summary" : "Show summary"}
          <svg aria-hidden="true" viewBox="0 0 20 20" className={cx("h-4 w-4 transition-transform motion-reduce:transition-none", open && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5.5 8l4.5 4.5L14.5 8" />
          </svg>
        </button>
      </div>

      {open && (
        <div id="result-body" className="space-y-6 border-t border-line px-5 pb-5 pt-6">
          <div className="space-y-4">
            <h3 id="verdict" className="display text-ink">{verdict.headline}</h3>
            {/* The chart (70%) and the test details (30%); stacked on small screens, chart first. */}
            <div className="grid gap-4 lg:grid-cols-[7fr_3fr]">
              {chart ?? (
                <div className="rounded-xl border border-line p-5 text-sm text-muted">{verdict.rates || verdict.detail || "No conversion rate to chart."}</div>
              )}
              <TestDetails dates={dates} shortRange={shortRange} marketLabel={marketLabel} srm={srm} sessions={sessions} variantCount={variantCount} />
            </div>
          </div>

          {decision && <SummaryBody decision={decision} />}
        </div>
      )}
    </section>
  );
}

function TestDetails({ dates, shortRange, marketLabel, srm, sessions, variantCount }: { dates: DateRange; shortRange: boolean; marketLabel: string; srm: SrmResult | null; sessions: number | null; variantCount: { shown: number; total: number } }) {
  const days = periodDays(dates.from, dates.to);
  const row = "border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0";
  return (
    <section aria-labelledby="details-title" className="rounded-xl border border-line p-4 sm:p-5">
      <h4 id="details-title" className="mb-3 text-sm font-semibold text-ink">About this test</h4>
      <dl className="text-sm">
        <div className={row}>
          <dt className="text-xs text-muted">Dates</dt>
          <dd className="mt-0.5 text-ink">
            {formatDate(dates.from)} to {formatDate(dates.to)} ({days} {days === 1 ? "day" : "days"})
          </dd>
          {shortRange && (
            <dd className="mt-2">
              <Badge tone="warn" title="Under 14 days of data. A single week can be skewed by a sale or a weekend.">
                Short range: treat this as an early read
              </Badge>
            </dd>
          )}
        </div>
        <div className={row}>
          <dt className="text-xs text-muted">Markets</dt>
          <dd className="mt-0.5 text-ink">{marketLabel}</dd>
        </div>
        {sessions !== null && (
          <div className={row}>
            <dt className="text-xs text-muted">Visitors</dt>
            <dd className="mt-0.5 tabular-nums text-ink">{count.format(sessions)} sessions,{" "}
              {variantCount.shown === variantCount.total ? "all variants" : `${variantCount.shown} of ${variantCount.total} variants`}</dd>
          </div>
        )}
        {srm && (
          <div className={row}>
            <dt className="text-xs text-muted">Traffic split</dt>
            <dd className="mt-1">
              {/* Just the fact, no advice: some brands split traffic unevenly on purpose (e.g. 80/20). Same colour as "Watch". */}
              <Badge tone={srm.mismatch ? "warn" : "good"} title={`Chi-square test against an equal split: χ² = ${srm.chiSquare.toFixed(2)}, ${formatP(srm.pValue)}`}>
                {srm.mismatch ? "Uneven" : "Even"}
              </Badge>
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}

function SummaryBody({ decision }: { decision: Decision }) {
  const { challenger: chal, reference: ref } = decision;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <RecommendationCard decision={decision} />
        <RevenueCard decision={decision} />
        <RangeCard decision={decision} />
        <MarketsCard decision={decision} />
      </div>

      {/* Both panels stretch to the taller one's height. min-w-0 lets them shrink on phones, so the market table scrolls inside its panel instead of widening the page. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel labelledBy="side-effects-title" className="min-w-0">
          <PanelHeader
            id="side-effects-title"
            title={decision.status === "keep" ? `If you switched to ${chal}` : `Side effects of ${chal}`}
            subtitle={`Other rates and averages compared with ${ref}.`}
            info={
              <Tooltip
                label="How side effects are judged"
                content={
                  <>
                    <TipLine label="Better">the metric moved the good way for it (e.g. refund rate going down).</TipLine>
                    <TipLine label="Watch">it moved the bad way. Check it before rolling out.</TipLine>
                    <TipLine label="No change">the difference is under 0.01%.</TipLine>
                    <TipLine label="Note">these have no significance test, because the file has no per-order data for them.</TipLine>
                  </>
                }
              />
            }
          />
          <SideEffects items={decision.sideEffects} />
          {decision.sideEffects.length > 0 && (
            <p className="px-5 pb-5 text-xs text-muted">These have no significance test, so “Watch” means check it before rolling out.</p>
          )}
        </Panel>
        <Panel labelledBy="markets-title" className="min-w-0">
          <PanelHeader
            id="markets-title"
            title="Market by market"
            subtitle={`${decision.goal.label} of ${chal} compared with ${ref} in each market.`}
            info={
              <Tooltip
                label="How market results are judged"
                content={
                  <>
                    <TipLine label="Change">green when {chal} has a higher {decision.goal.noun} than {ref} in that market, red when lower.</TipLine>
                    <TipLine label="Better / Worse">the gap is significant in that market alone (two-proportion z-test, p &lt; 0.05).</TipLine>
                    <TipLine label="Could be chance">the market doesn&apos;t have enough visitors to prove the gap yet.</TipLine>
                  </>
                }
              />
            }
          />
          <Markets items={decision.markets} chal={chal} ref_={ref} />
        </Panel>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* KPI cards                                                           */
/* ------------------------------------------------------------------ */

function Card({ title, value, sub, tone, icon, info }: { title: string; value: string; sub: ReactNode; tone: Tone; icon: ReactNode; info: ReactNode }) {
  const cut = title.lastIndexOf(" ") + 1;
  const head = title.slice(0, cut);
  const last = title.slice(cut);
  return (
    <article className="flex min-w-0 flex-col rounded-xl border border-line bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 pt-0.5 text-sm font-medium text-muted">
          {head}
          {/* The last word and the (i) wrap together, so the icon never sits alone on a line. */}
          <span className="whitespace-nowrap">
            {last}
            <span className="ml-1 inline-block align-[-0.3em]">
              <Tooltip label={`How “${title}” works`} content={info} />
            </span>
          </span>
        </h3>
        <span aria-hidden="true" className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-lg", TILE[tone])}>
          <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            {icon}
          </svg>
        </span>
      </div>
      <p className="-mt-1 line-clamp-2 break-words text-2xl font-semibold leading-tight tabular-nums text-ink" title={value}>{value}</p>
      <p className="mt-2 text-xs text-muted">{sub}</p>
    </article>
  );
}

const ICONS = {
  check: <><circle cx="10" cy="10" r="7.25" /><path d="M6.75 10.25l2.25 2.25 4.25-4.5" /></>,
  shield: <><path d="M10 2.75l6 2.25v4.5c0 3.75-2.6 6.4-6 7.75-3.4-1.35-6-4-6-7.75V5z" /></>,
  clock: <><circle cx="10" cy="10" r="7.25" /><path d="M10 6v4.25l2.75 1.75" /></>,
  dollar: <><path d="M10 2.75v14.5" /><path d="M13.5 6.25c-.5-1.2-1.8-2-3.5-2-2 0-3.5 1-3.5 2.6 0 3.6 7.25 1.9 7.25 5.5 0 1.6-1.6 2.65-3.75 2.65-1.85 0-3.3-.85-3.85-2.25" /></>,
  range: <><path d="M3 10h14" /><path d="M5.5 6.5v7M14.5 6.5v7" /><circle cx="10" cy="10" r="1.6" /></>,
  globe: <><circle cx="10" cy="10" r="7.25" /><path d="M2.75 10h14.5M10 2.75c2 2 2.9 4.5 2.9 7.25S12 15.25 10 17.25C8 15.25 7.1 12.75 7.1 10S8 4.75 10 2.75z" /></>,
};

const COLOURS = (lines: string) => <TipLine label="Colours">{lines}</TipLine>;

function recommendationInfo(d: Decision) {
  return (
    <>
      <TipLine label="How it's decided">each variant&apos;s {d.goal.noun} is tested against {d.reference} with a two-proportion z-test at 95% confidence.</TipLine>
      <TipLine label="Ship">a variant has a significantly higher {d.goal.noun} (the best one is named).</TipLine>
      <TipLine label={`Keep ${d.reference}`}>every variant has a significantly lower {d.goal.noun}.</TipLine>
      <TipLine label="Before shipping">check the revenue card and side effects too: a win on {d.goal.noun} can still lower order value.</TipLine>
      <TipLine label="Keep testing">the differences could still be chance.</TipLine>
      {COLOURS("green = ship, grey = keep the baseline, amber = keep testing.")}
    </>
  );
}

function RecommendationCard({ decision: d }: { decision: Decision }) {
  const lift = d.lift;
  const noun = d.goal.noun;
  const info = recommendationInfo(d);
  if (d.status === "ship")
    return (
      <Card
        title="Recommendation"
        info={info}
        value={`Ship ${d.challenger}`}
        tone="good"
        icon={ICONS.check}
        sub={<>{d.goal.label} {formatLift(lift)} vs {d.reference}, significant at 95%{d.pValue !== null && ` (${formatP(d.pValue)})`}.</>}
      />
    );
  if (d.status === "keep")
    return (
      <Card
        title="Recommendation"
        info={info}
        value={`Keep ${d.reference}`}
        tone="neutral"
        icon={ICONS.shield}
        sub={<>Every variant has a lower {noun}. The closest, {d.challenger}, is at {formatLift(lift)}.</>}
      />
    );
  return (
    <Card
      title="Recommendation"
      info={info}
      value="Keep testing"
      tone="warn"
      icon={ICONS.clock}
      sub={
        lift !== null && lift > 0
          ? <>{d.challenger} leads on {noun} by {formatLift(lift)}, but that could still be chance.</>
          : <>No variant beats {d.reference} yet, and the gaps could still be chance.</>
      }
    />
  );
}

function RevenueCard({ decision: d }: { decision: Decision }) {
  const r = d.revenue;
  const info = (
    <>
      <TipLine label="Formula">(revenue per visitor of {d.challenger} − revenue per visitor of {d.reference}) × all visitors in the selected markets.</TipLine>
      {r && (
        <TipLine label="Here">
          ({formatValue(r.challengerRpv, "currency_usd")} − {formatValue(r.referenceRpv, "currency_usd")}) × {count.format(r.sessions)} = {signedMoney(r.duringTest)} over {r.days} days,
          then ÷ {r.days} × 30 = {signedMoney(r.per30Days)}.
        </TipLine>
      )}
      <TipLine label="Note">an estimate. Revenue has no significance test, and it assumes traffic stays the same.</TipLine>
      {COLOURS("green = more revenue, red = less.")}
    </>
  );
  if (!r) return <Card title="Revenue change per 30 days" info={info} value="—" tone="neutral" icon={ICONS.dollar} sub="Needs revenue and sessions in the data." />;
  return (
    <Card
      title="Revenue change per 30 days"
      info={info}
      value={signedMoney(r.per30Days)}
      tone={r.per30Days > 0 ? "good" : r.per30Days < 0 ? "bad" : "neutral"}
      icon={ICONS.dollar}
      sub={
        <>
          Estimate if all {count.format(r.sessions)} visitors had seen {d.challenger}: {signedMoney(r.duringTest)} over the {r.days}-day test.
        </>
      }
    />
  );
}

function RangeCard({ decision: d }: { decision: Decision }) {
  const i = d.interval;
  const info = (
    <>
      <TipLine label="What it is">the 95% confidence interval for the change in {d.goal.noun} of {d.challenger} vs {d.reference}. The real change is very likely inside this range.</TipLine>
      <TipLine label="Formula">difference in {d.goal.noun}s ± 1.96 × its standard error, divided by {d.reference}&apos;s rate.</TipLine>
      {COLOURS("green = the whole range is above 0 (a real gain), red = all below 0 (a real loss), amber = it includes 0 (maybe no change).")}
    </>
  );
  const title = `Likely ${d.goal.noun} change`;
  if (!i) return <Card title={title} info={info} value="—" tone="neutral" icon={ICONS.range} sub={`Needs ${d.goal.numerator.replace(/_/g, " ")} and ${d.goal.denominator} in the data.`} />;
  const tone: Tone = i.low > 0 ? "good" : i.high < 0 ? "bad" : "warn";
  return (
    <Card
      title={title}
      info={info}
      value={`${pct1(i.low)} to ${pct1(i.high)}`}
      tone={tone}
      icon={ICONS.range}
      sub={
        <>
          95% range for {d.challenger} vs {d.reference}.{" "}
          {tone === "warn" ? "It includes zero, so there may be no real change." : "It doesn't include zero."}
        </>
      }
    />
  );
}

function MarketsCard({ decision: d }: { decision: Decision }) {
  const known = d.markets.filter((m) => m.lift !== null);
  const ahead = known.filter((m) => (m.lift ?? 0) > 0).length;
  const sig = known.filter((m) => m.outcome === "better" || m.outcome === "worse").length;
  const unclear = known.filter((m) => m.outcome === "unclear").length;
  const tone: Tone = !known.length ? "neutral" : ahead === known.length ? "good" : ahead === 0 ? "bad" : "warn";
  const parts = [sig ? `${sig} significant` : "", unclear ? `${unclear} could be chance` : ""].filter(Boolean);
  return (
    <Card
      title="Markets ahead"
      info={
        <>
          <TipLine label="What it counts">markets where {d.challenger}&apos;s {d.goal.noun} is higher than {d.reference}&apos;s.</TipLine>
          <TipLine label="Significant">that market&apos;s own z-test gives p &lt; 0.05. Small markets often show &ldquo;could be chance&rdquo; even when they trend up.</TipLine>
          {COLOURS("green = ahead in every market, amber = in some, red = in none.")}
        </>
      }
      value={known.length ? `${ahead} of ${known.length}` : "—"}
      tone={tone}
      icon={ICONS.globe}
      sub={known.length ? `${d.challenger} has a higher ${d.goal.noun} in ${ahead} of ${known.length}. ${parts.join(", ")}.` : `No market has ${d.goal.noun} data.`}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Panels                                                              */
/* ------------------------------------------------------------------ */

const STATUS: Record<SideEffect["direction"], { tone: Tone; label: string }> = {
  better: { tone: "good", label: "Better" },
  same: { tone: "neutral", label: "No change" },
  worse: { tone: "warn", label: "Watch" },
  unknown: { tone: "neutral", label: "No data" },
};

function SideEffects({ items }: { items: SideEffect[] }) {
  if (!items.length) return <p className="px-5 pb-5 text-sm text-muted">There are no other rates or averages in this data.</p>;
  return (
    <ul className="max-h-[26rem] overflow-y-auto px-5 pb-2">
      {items.map((s) => {
        const st = STATUS[s.direction];
        return (
          <li key={s.def.key} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center sm:grid-cols-[minmax(0,1fr)_auto_5.5rem] gap-3 border-t border-line py-3 first:border-t-0">
            <div className="min-w-0">
              {/* Phones wrap long names; wider screens keep one line. */}
              <p className="break-words text-sm font-medium text-ink sm:truncate" title={s.def.label}>{s.def.label}</p>
              <p className="text-xs tabular-nums text-muted">
                {formatValue(s.reference, s.def.format)} → {formatValue(s.challenger, s.def.format)}
              </p>
            </div>
            <LiftBadge lift={s.lift} higherIsBetter={s.def.higherIsBetter} />
            <span className="justify-self-end">
              <Badge tone={st.tone}>{st.label}</Badge>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const OUTCOME: Record<MarketResult["outcome"], { tone: Tone; label: string }> = {
  better: { tone: "good", label: "Better" },
  worse: { tone: "bad", label: "Worse" },
  unclear: { tone: "neutral", label: "Could be chance" },
  unknown: { tone: "neutral", label: "No data" },
};

function Markets({ items, chal, ref_ }: { items: MarketResult[]; chal: string; ref_: string }) {
  const th = "px-3 py-2 text-xs font-medium text-muted first:pl-5 last:pr-5";
  const td = "px-3 py-3 first:pl-5 last:pr-5";
  return (
    <>
      {/* Compact rows (like Side effects) where the panel is narrow: phones, and half-width panels on mid-size screens. The table is used where it fits. */}
      <ul className="max-h-[26rem] overflow-y-auto px-5 pb-2 sm:hidden lg:block xl:hidden">
        {items.map((m) => {
          const o = OUTCOME[m.outcome];
          return (
            <li key={m.market} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-t border-line py-3 first:border-t-0">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{m.market}</p>
                <p className="text-xs tabular-nums text-muted">
                  {formatValue(m.reference, "rate")} → {formatValue(m.challenger, "rate")}
                </p>
              </div>
              <LiftBadge lift={m.lift} higherIsBetter />
              <span className="justify-self-end">
                <Badge tone={o.tone} title={m.pValue !== null ? formatP(m.pValue) : undefined}>{o.label}</Badge>
              </span>
            </li>
          );
        })}
      </ul>
      <div className="hidden max-h-[26rem] overflow-auto pb-2 sm:block lg:hidden xl:block">
        <table className="w-full min-w-[30rem] text-sm">
          <thead>
            <tr className="sticky top-0 z-10 border-b border-line bg-surface text-left">
              <th scope="col" className={th}>Market</th>
              <th scope="col" className={cx(th, "text-right")}><span className="inline-block max-w-[8rem] truncate align-bottom" title={ref_}>{ref_}</span></th>
              <th scope="col" className={cx(th, "text-right")}><span className="inline-block max-w-[8rem] truncate align-bottom" title={chal}>{chal}</span></th>
              <th scope="col" className={cx(th, "text-right")}>Change</th>
              <th scope="col" className={cx(th, "text-right")}>Result</th>
            </tr>
          </thead>
          <tbody>
            {items.map((m) => {
              const o = OUTCOME[m.outcome];
              return (
                <tr key={m.market} className="border-b border-line last:border-0">
                  <th scope="row" className={cx(td, "text-left font-medium text-ink")}>{m.market}</th>
                  <td className={cx(td, "text-right tabular-nums")}>{formatValue(m.reference, "rate")}</td>
                  <td className={cx(td, "text-right tabular-nums")}>{formatValue(m.challenger, "rate")}</td>
                  <td className={cx(td, "text-right")}><LiftBadge lift={m.lift} higherIsBetter /></td>
                  <td className={cx(td, "text-right")}>
                    <Badge tone={o.tone} title={m.pValue !== null ? formatP(m.pValue) : undefined}>{o.label}</Badge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
