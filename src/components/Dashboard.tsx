"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { partlyOutside, selectSegments, type Segment, type TestSummary } from "@/lib/analysis";
import { DEFAULT_PRESET, isIsoDate, isRangePreset, presetRange, RANGE_PRESETS, type DateRange, type FixedPreset, type RangePreset } from "@/lib/date-range";
import { GROUP_LABELS, GROUP_ORDER } from "@/lib/metrics";
import type { MetricGroup } from "@/lib/types";
import { formatDate } from "@/lib/format";
import { buildComparison } from "@/lib/view-model";
import { ComparisonTable } from "./ComparisonTable";
import { useData } from "./DataProvider";
import { DateRangePicker } from "./DateRangePicker";
import { MarketBreakdown } from "./MarketBreakdown";
import { Select } from "./Select";
import { VerdictHero } from "./VerdictHero";
import { FieldLabel, inputClass, Segmented } from "./ui";

export interface InitialFilters {
  test?: string;
  market?: string;
  baseline?: string;
  metrics?: string;
  range?: string;
  from?: string;
  to?: string;
}

type MetricSet = "all" | "required" | MetricGroup;
const ALL = "ALL";

export function Dashboard({ initialFilters }: { initialFilters: InitialFilters }) {
  // Shared with the Upload CSV page, so uploaded data shows here too.
  const { tests, defs, index, labelOf } = useData();

  // ---- Filter state (seeded from the URL, validated against the data) ----
  const [testId, setTestId] = useState(() => tests.find((t) => t.id === initialFilters.test)?.id ?? tests[0]?.id ?? "");
  const test = tests.find((t) => t.id === testId) ?? tests[0];

  const [market, setMarket] = useState(() =>
    initialFilters.market && test?.markets.includes(initialFilters.market.toUpperCase()) ? initialFilters.market.toUpperCase() : ALL,
  );
  const [baseline, setBaseline] = useState(() =>
    initialFilters.baseline && test?.variants.includes(initialFilters.baseline) ? initialFilters.baseline : test?.variants[0] ?? "",
  );
  const [hidden, setHidden] = useState<string[]>([]);
  const [metricSet, setMetricSet] = useState<MetricSet>(() => {
    const m = initialFilters.metrics;
    return m === "required" || (GROUP_ORDER as string[]).includes(m ?? "") ? (m as MetricSet) : "all";
  });
  // A custom range from the URL is used only if both dates are valid and in order.
  const urlCustom =
    initialFilters.range === "custom" && isIsoDate(initialFilters.from) && isIsoDate(initialFilters.to) && initialFilters.from <= initialFilters.to;
  const [rangePreset, setRangePreset] = useState<RangePreset>(() =>
    urlCustom || (isRangePreset(initialFilters.range) && initialFilters.range !== "custom") ? (initialFilters.range as RangePreset) : defaultPresetFor(test),
  );
  const [customFrom, setCustomFrom] = useState(() => (urlCustom ? initialFilters.from! : test?.periodStart ?? ""));
  const [customTo, setCustomTo] = useState(() => (urlCustom ? initialFilters.to! : test?.periodEnd ?? ""));
  const [search, setSearch] = useState("");
  const [breakdownMetric, setBreakdownMetric] = useState("conversion_rate");

  // Keep selections valid when the dataset or test changes (e.g. after an upload).
  const safeMarket = market !== ALL && test?.markets.includes(market) ? market : ALL;
  const safeBaseline = test?.variants.includes(baseline) ? baseline : test?.variants[0] ?? "";
  const variants = (test?.variants ?? []).filter((v) => v === safeBaseline || !hidden.includes(v));
  const selectedMarkets = safeMarket === ALL ? test?.markets ?? [] : [safeMarket];
  const marketLabel = safeMarket === ALL ? `All markets: ${(test?.markets ?? []).join(", ")}` : `${safeMarket} only`;

  // ---- Date range: presets end on the latest date in this test's data ----
  const bounds: DateRange = { from: test?.periodStart ?? "", to: test?.periodEnd ?? "" };
  const range: DateRange = rangePreset === "custom" ? { from: customFrom || bounds.from, to: customTo || bounds.to } : presetRange(rangePreset, bounds);
  const segments = test ? selectSegments(test, selectedMarkets, range.from, range.to) : [];
  /** Every market's segments in the date range, for the by-market breakdown. */
  const rangeSegments = test ? test.segments.filter((s) => s.start >= range.from && s.end <= range.to) : [];
  const leftOut = test ? partlyOutside(test, selectedMarkets, range.from, range.to) : [];
  const presetRanges = Object.fromEntries(RANGE_PRESETS.map((p) => [p.value, presetRange(p.value, bounds)])) as Record<FixedPreset, DateRange>;
  /** Presets with no complete reporting period inside them are greyed out. */
  const unavailable = new Set<RangePreset>(RANGE_PRESETS.filter((p) => test && !presetAvailable(test, p.value)).map((p) => p.value));

  // Reflect filters in the URL so a view can be shared/bookmarked.
  useEffect(() => {
    if (!test) return;
    const params = new URLSearchParams();
    params.set("test", test.id);
    if (safeMarket !== ALL) params.set("market", safeMarket);
    if (safeBaseline !== test.variants[0]) params.set("baseline", safeBaseline);
    if (metricSet !== "all") params.set("metrics", metricSet);
    params.set("range", rangePreset);
    if (rangePreset === "custom") {
      params.set("from", customFrom);
      params.set("to", customTo);
    }
    window.history.replaceState(null, "", `?${params.toString()}`);
  }, [test, safeMarket, safeBaseline, metricSet, rangePreset, customFrom, customTo]);

  const visibleDefs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return defs.filter((d) => {
      if (metricSet === "required" && !d.required) return false;
      if (metricSet !== "all" && metricSet !== "required" && d.group !== metricSet) return false;
      return !q || d.label.toLowerCase().includes(q) || d.key.includes(q);
    });
  }, [defs, metricSet, search]);

  const comparison = useMemo(
    () => (test ? buildComparison(index, test.id, segments, variants, safeBaseline, defs, labelOf) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- arrays are derived from the keys below
    [index, test?.id, segments.join(), variants.join(), safeBaseline, defs, labelOf],
  );
  const visibleRows = comparison?.rows.filter((r) => visibleDefs.includes(r.def)) ?? [];

  // ---- Actions ----
  function changeTest(id: string) {
    const next = tests.find((t) => t.id === id);
    setTestId(id);
    setMarket(ALL);
    setBaseline(next?.variants[0] ?? "");
    setHidden([]);
    setCustomFrom(next?.periodStart ?? "");
    setCustomTo(next?.periodEnd ?? "");
    setRangePreset(defaultPresetFor(next));
  }

  function showFullRange() {
    setCustomFrom(bounds.from);
    setCustomTo(bounds.to);
    setRangePreset("custom");
  }

  if (!test || !comparison) {
    return (
      <div className="rounded-xl border border-line bg-surface p-8">
        <h2 className="text-lg font-semibold text-ink">No test results to show</h2>
        <p className="mt-1 max-w-prose text-sm text-muted">The data file couldn&apos;t be read or has no valid rows. Upload a CSV to see results.</p>
        <Link href="/data" className="mt-4 inline-block rounded-md bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90">
          Upload CSV
        </Link>
      </div>
    );
  }

  return (
    <div className="@container space-y-10">
      {/* Filters: one row on wide screens, wrapping on smaller ones. */}
      <section aria-label="Filters" className="flex flex-wrap items-end gap-x-4 gap-y-4 border-b border-line pb-6 @[68rem]:flex-nowrap">
        <div className="w-full min-w-0 sm:w-auto sm:min-w-[16rem] sm:flex-1">
          <FieldLabel id="test-label">Test</FieldLabel>
          <Select
            labelId="test-label"
            value={test.id}
            onChange={changeTest}
            options={tests.map((t) => ({ value: t.id, label: `${t.name} (${t.id})` }))}
          />
        </div>
        <div className="shrink-0">
          <FieldLabel id="market-label">Market</FieldLabel>
          <Segmented
            label="Market"
            value={safeMarket}
            onChange={setMarket}
            options={[{ value: ALL, label: "All" }, ...test.markets.map((m) => ({ value: m, label: m }))]}
          />
        </div>
        <div className="w-40 shrink-0">
          <FieldLabel id="baseline-label">Compare with</FieldLabel>
          <Select labelId="baseline-label" value={safeBaseline} onChange={setBaseline} options={test.variants.map((v) => ({ value: v, label: v }))} />
        </div>
        {test.variants.length > 2 && (
          <div className="w-40 shrink-0">
            <FieldLabel id="variants-label">Variants</FieldLabel>
            <Select
              multiple
              labelId="variants-label"
              value={variants}
              onChange={(shown) => setHidden(test.variants.filter((v) => v !== safeBaseline && !shown.includes(v)))}
              display={variants.length === test.variants.length ? `All ${variants.length} shown` : `${variants.length} of ${test.variants.length} shown`}
              options={test.variants.map((v) => ({ value: v, label: v, hint: v === safeBaseline ? "Baseline" : undefined, disabled: v === safeBaseline }))}
            />
          </div>
        )}
        <div className="shrink-0">
          <FieldLabel id="dates-label">Dates</FieldLabel>
          <DateRangePicker
            labelId="dates-label"
            preset={rangePreset}
            presetRanges={presetRanges}
            unavailable={unavailable}
            bounds={bounds}
            applied={range}
            onPreset={setRangePreset}
            onCustom={(r) => {
              setCustomFrom(r.from);
              setCustomTo(r.to);
              setRangePreset("custom");
            }}
          />
        </div>
      </section>

      {segments.length === 0 ? (
        <section aria-labelledby="no-data" className="rounded-xl border border-line bg-surface p-6">
          <h2 id="no-data" className="text-lg font-semibold text-ink">
            No complete reporting period between {formatDate(range.from)} and {formatDate(range.to)}
          </h2>
          <p className="mt-2 max-w-prose text-sm text-muted">
            Results are only combined from whole reporting periods, so numbers are never estimated for part of a period. This test reports{" "}
            {describePeriods(test.segments)}. Choose a wider range, or show every date this test has.
          </p>
          <button type="button" onClick={showFullRange} className="mt-4 rounded-md bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90">
            Show the full date range
          </button>
        </section>
      ) : (
      <>
      <VerdictHero
        test={test}
        baseline={safeBaseline}
        comparison={comparison}
        marketLabel={marketLabel}
        coverage={coverageOf(test.segments.filter((s) => segments.includes(s.id)))}
        leftOut={new Set(leftOut.map((s) => `${s.start}|${s.end}`)).size}
      />

      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[12rem]">
            <FieldLabel id="metric-set-label">Metric group</FieldLabel>
            <Select<MetricSet>
              labelId="metric-set-label"
              value={metricSet}
              onChange={setMetricSet}
              options={[
                { value: "all", label: `All metrics (${defs.length})` },
                { value: "required", label: "The 8 core metrics" },
                ...GROUP_ORDER.filter((g) => defs.some((d) => d.group === g)).map((g) => ({ value: g as MetricSet, label: GROUP_LABELS[g] })),
              ]}
            />
          </div>
          <div className="min-w-[12rem] flex-1 sm:max-w-xs">
            <FieldLabel htmlFor="metric-search">Find a metric</FieldLabel>
            <input
              id="metric-search"
              type="search"
              maxLength={60}
              placeholder="Rate, revenue, cart…"
              className={inputClass}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <ComparisonTable
          rows={visibleRows}
          variants={variants}
          baseline={safeBaseline}
          sessionsByVariant={comparison.sessionsByVariant}
          labelOf={labelOf}
          marketLabel={marketLabel}
        />
      </div>

      <MarketBreakdown
        index={index}
        testId={test.id}
        markets={test.markets}
        segments={rangeSegments}
        variants={variants}
        baseline={safeBaseline}
        defs={defs}
        metricKey={breakdownMetric}
        onMetricChange={setBreakdownMetric}
        labelOf={labelOf}
      />
      </>
      )}
    </div>
  );
}

/** Earliest start and latest end of the segments actually used. */
function coverageOf(segs: Segment[]): DateRange {
  return {
    from: segs.reduce((m, s) => (s.start < m ? s.start : m), segs[0]?.start ?? ""),
    to: segs.reduce((m, s) => (s.end > m ? s.end : m), segs[0]?.end ?? ""),
  };
}

/** "one period, Oct 1 to Oct 21, 2026" or "3 periods between Nov 1 and Nov 21, 2026". */
function describePeriods(segs: Segment[]): string {
  const periods = new Set(segs.map((s) => `${s.start}|${s.end}`));
  const c = coverageOf(segs);
  return periods.size === 1
    ? `its data as one period, ${formatDate(c.from)} to ${formatDate(c.to)}`
    : `${periods.size} periods between ${formatDate(c.from)} and ${formatDate(c.to)}`;
}

function presetAvailable(test: TestSummary, preset: FixedPreset): boolean {
  const r = presetRange(preset, { from: test.periodStart, to: test.periodEnd });
  return selectSegments(test, test.markets, r.from, r.to).length > 0;
}

/** "Last 30 days" if it holds a complete period; otherwise every date the test has. */
function defaultPresetFor(test: TestSummary | undefined): RangePreset {
  return !test || presetAvailable(test, DEFAULT_PRESET) ? DEFAULT_PRESET : "custom";
}
