"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { Decision, MarketResult, SideEffect } from "@/lib/decision";
import { formatLift, formatP, formatValue } from "@/lib/format";
import { Badge, cx, LiftBadge, Panel, PanelHeader } from "./ui";

/**
 * What a decision-maker needs from the test, in one place: what to do, what
 * it is worth, what else it moves and whether it holds in every market.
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

const OPEN_KEY = "ab-dashboard:summary-open";

/**
 * Optional extras beyond the required metrics, behind a show/hide heading.
 * Closed by default so the required table sits right under the verdict; the
 * choice is remembered in this browser (a convenience only, so failures are ignored).
 */
export function DecisionSummary({ decision }: { decision: Decision }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(window.localStorage.getItem(OPEN_KEY) === "1");
    } catch {
      /* storage unavailable: stay closed */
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
    <section aria-labelledby="summary-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl border border-line bg-surface px-5 py-4">
        <div className="min-w-0">
          <h2 id="summary-title" className="text-lg font-semibold text-ink">Decision summary</h2>
          <p className="mt-0.5 text-sm text-muted">
            Optional: the recommendation, revenue impact, side effects and market-by-market results for {decision.challenger}.
          </p>
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls="summary-body"
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-ink px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas"
        >
          {open ? "Hide summary" : "Show summary"}
          <svg aria-hidden="true" viewBox="0 0 20 20" className={cx("h-4 w-4 transition-transform motion-reduce:transition-none", open && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5.5 8l4.5 4.5L14.5 8" />
          </svg>
        </button>
      </div>
      {open && <SummaryBody decision={decision} />}
    </section>
  );
}

function SummaryBody({ decision }: { decision: Decision }) {
  const { challenger: chal, reference: ref } = decision;
  return (
    <div id="summary-body" className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <RecommendationCard decision={decision} />
        <RevenueCard decision={decision} />
        <RangeCard decision={decision} />
        <MarketsCard decision={decision} />
      </div>

      {/* Both panels stretch to the taller one's height. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel labelledBy="side-effects-title">
          <PanelHeader
            id="side-effects-title"
            title={decision.status === "keep" ? `If you switched to ${chal}` : `Side effects of ${chal}`}
            subtitle={`Other rates and averages compared with ${ref}.`}
          />
          <SideEffects items={decision.sideEffects} />
          {decision.sideEffects.length > 0 && (
            <p className="px-5 pb-5 text-xs text-muted">These have no significance test, so “Watch” means check it before rolling out.</p>
          )}
        </Panel>
        <Panel labelledBy="markets-title">
          <PanelHeader id="markets-title" title="Market by market" subtitle={`Conversion rate of ${chal} compared with ${ref} in each market.`} />
          <Markets items={decision.markets} chal={chal} ref_={ref} />
        </Panel>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* KPI cards                                                           */
/* ------------------------------------------------------------------ */

function Card({ title, value, sub, tone, icon }: { title: string; value: string; sub: ReactNode; tone: Tone; icon: ReactNode }) {
  return (
    <article className="flex min-w-0 flex-col rounded-xl border border-line bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 truncate pt-0.5 text-sm font-medium text-muted" title={title}>{title}</h3>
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

function RecommendationCard({ decision: d }: { decision: Decision }) {
  const lift = d.conversionLift;
  if (d.status === "ship")
    return (
      <Card
        title="Recommendation"
        value={`Ship ${d.challenger}`}
        tone="good"
        icon={ICONS.check}
        sub={<>Converts {formatLift(lift)} vs {d.reference}, significant at 95%{d.pValue !== null && ` (${formatP(d.pValue)})`}.</>}
      />
    );
  if (d.status === "keep")
    return (
      <Card
        title="Recommendation"
        value={`Keep ${d.reference}`}
        tone="neutral"
        icon={ICONS.shield}
        sub={<>Every variant converts worse. The closest, {d.challenger}, is at {formatLift(lift)}.</>}
      />
    );
  return (
    <Card
      title="Recommendation"
      value="Keep testing"
      tone="warn"
      icon={ICONS.clock}
      sub={
        lift !== null && lift > 0
          ? <>{d.challenger} leads by {formatLift(lift)}, but that could still be chance.</>
          : <>No variant beats {d.reference} yet, and the gaps could still be chance.</>
      }
    />
  );
}

function RevenueCard({ decision: d }: { decision: Decision }) {
  const r = d.revenue;
  if (!r) return <Card title="Revenue change per 30 days" value="—" tone="neutral" icon={ICONS.dollar} sub="Needs revenue and sessions in the data." />;
  return (
    <Card
      title="Revenue change per 30 days"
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
  if (!i) return <Card title="Likely conversion change" value="—" tone="neutral" icon={ICONS.range} sub="Needs sessions and purchases in the data." />;
  const tone: Tone = i.low > 0 ? "good" : i.high < 0 ? "bad" : "warn";
  return (
    <Card
      title="Likely conversion change"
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
      value={known.length ? `${ahead} of ${known.length}` : "—"}
      tone={tone}
      icon={ICONS.globe}
      sub={known.length ? `${d.challenger} converts better in ${ahead} of ${known.length}. ${parts.join(", ")}.` : "No market has conversion rate data."}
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
          <li key={s.def.key} className="grid grid-cols-[minmax(0,1fr)_auto_5.5rem] items-center gap-3 border-t border-line py-3 first:border-t-0">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink" title={s.def.label}>{s.def.label}</p>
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
    <div className="max-h-[26rem] overflow-auto pb-2">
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
  );
}
