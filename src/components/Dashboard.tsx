"use client";

import { useEffect, useMemo, useState } from "react";
import type { TestSummary } from "@/lib/analysis";
import {
  availablePresets,
  coveredRange,
  hasSeveralPeriods,
  isIsoDate,
  isRangePreset,
  presetRange,
  rangeDays,
  segmentsInRange,
  SHORT_DAYS,
  type DateRange,
  type RangePreset,
} from "@/lib/date-range";
import { GROUP_LABELS, GROUP_ORDER } from "@/lib/metrics";
import type { MetricGroup } from "@/lib/types";
import { buildComparison, metricsWithData } from "@/lib/view-model";
import { buildDecision } from "@/lib/decision";
import { buildVerdict, CONVERSION, goalCells } from "@/lib/goals";
import { ComparisonTable } from "./ComparisonTable";
import { DateRangePicker } from "./DateRangePicker";
import { useData } from "./DataProvider";
import { MarketBreakdown } from "./MarketBreakdown";
import { Select } from "./Select";
import { UploadDialog } from "./UploadDialog";
import { ResultSection } from "./ResultSection";
import { ConversionChart } from "./ConversionChart";
import { conversionByMarket, conversionOverTime } from "@/lib/chart-data";
import { variantStyles } from "@/lib/variant-colors";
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

/**
 * A first visit shows the sample data. If the visitor clears it, the data popup
 * opens; otherwise it's one click away in the header.
 */
export function Dashboard({ initialFilters }: { initialFilters: InitialFilters }) {
  const { ready, restoring, tests } = useData();
  const [uploadOpen, setUploadOpen] = useState(false);
  const empty = tests.length === 0;

  // Open the popup when there is nothing to show (after clearing the data).
  useEffect(() => {
    if (ready && empty) setUploadOpen(true);
  }, [ready, empty]);

  const dialog = <UploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} />;

  const content = !ready ? (
    <div className="mx-auto max-w-sm py-16 text-center" role="status" aria-live="polite">
      <p className="text-sm text-muted">{restoring !== null ? "Loading your saved data…" : "Loading your data…"}</p>
      {restoring !== null && (
        <div
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-neutral-soft"
          role="progressbar"
          aria-label="Loading your saved data"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(restoring * 100)}
        >
          <div className="h-full rounded-full bg-good transition-[width] duration-150 ease-out" style={{ width: `${Math.max(4, Math.round(restoring * 100))}%` }} />
        </div>
      )}
    </div>
  ) : empty ? (
    <section aria-labelledby="no-data" className="rounded-xl border border-line bg-surface px-6 py-12 text-center">
      <h2 id="no-data" className="text-lg font-semibold text-ink">No test data yet</h2>
      <p className="mx-auto mt-1 max-w-prose text-sm text-muted">Upload a CSV of your A/B test results, or try the sample data, to compare variants side by side.</p>
      <button type="button" onClick={() => setUploadOpen(true)} className="mt-5 rounded-md bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90">
        Upload CSV
      </button>
    </section>
  ) : (
    <Results initialFilters={initialFilters} />
  );

  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-2.5 px-4 sm:px-6">
          <Logo />
          <h1 className="text-base font-semibold text-ink">A/B Test Dashboard</h1>
          {ready && (
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="ml-auto inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 13V3.5M6.25 7.25L10 3.5l3.75 3.75" />
                <path d="M3.5 12.5v2.75c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25V12.5" />
              </svg>
              Upload CSV
            </button>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">{content}</main>
      {dialog}
    </>
  );
}

/** Two bars side by side: a control and a variant being compared. */
function Logo() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="h-8 w-8 shrink-0">
      <rect width="32" height="32" rx="8" className="fill-ink" />
      <rect x="9" y="13" width="5.5" height="11" rx="1.5" fill="#ffffff" fillOpacity="0.55" />
      <rect x="17.5" y="8" width="5.5" height="16" rx="1.5" fill="#ffffff" />
    </svg>
  );
}

/** The URL's range if valid for this test, else "All dates". */
function initialRange(f: InitialFilters, test: TestSummary | undefined): { preset: RangePreset; from: string; to: string } {
  const all = { preset: "all" as RangePreset, from: test?.periodStart ?? "", to: test?.periodEnd ?? "" };
  if (!test || !hasSeveralPeriods(test)) return all;
  if (f.range === "custom" && isIsoDate(f.from) && isIsoDate(f.to) && f.from <= f.to) return { preset: "custom", from: f.from, to: f.to };
  if (isRangePreset(f.range) && f.range !== "custom" && (f.range === "all" || availablePresets(test).includes(f.range))) return { ...all, preset: f.range };
  return all;
}

function Results({ initialFilters }: { initialFilters: InitialFilters }) {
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
  const [range0] = useState(() => initialRange(initialFilters, test));
  const [rangePreset, setRangePreset] = useState<RangePreset>(range0.preset);
  const [custom, setCustom] = useState<DateRange>({ from: range0.from, to: range0.to });
  const [search, setSearch] = useState("");
  const [breakdownMetric, setBreakdownMetric] = useState("conversion_rate");

  // Keep selections valid when the dataset or test changes (e.g. after an upload).
  const safeMarket = market !== ALL && test?.markets.includes(market) ? market : ALL;
  const safeBaseline = test?.variants.includes(baseline) ? baseline : test?.variants[0] ?? "";
  const variants = (test?.variants ?? []).filter((v) => v === safeBaseline || !hidden.includes(v));
  const selectedMarkets = safeMarket === ALL ? test?.markets ?? [] : [safeMarket];
  const allMarkets = test?.markets ?? [];
  // Name the markets while the list is short; just count them once it is long.
  const marketLabel =
    safeMarket !== ALL ? `${safeMarket} only` : allMarkets.length <= 6 ? `All markets: ${allMarkets.join(", ")}` : `All ${allMarkets.length} markets`;

  // ---- Dates: only whole reporting periods inside the range are combined ----
  // A test with one reporting period can't be split into shorter ranges: the filter shows, but only "All dates" works.
  const showDates = !!test && hasSeveralPeriods(test);
  const bounds: DateRange = { from: test?.periodStart ?? "", to: test?.periodEnd ?? "" };
  const presets = test ? availablePresets(test) : [];
  const safePreset: RangePreset = !showDates ? "all" : rangePreset === "custom" || rangePreset === "all" || presets.includes(rangePreset) ? rangePreset : "all";
  const wanted = safePreset === "custom" ? custom : presetRange(safePreset, bounds);
  // Fall back to every date if the range holds no whole period (e.g. an old link).
  const covered = (test && coveredRange(test, wanted)) ?? bounds;
  const rangeSegments = test ? segmentsInRange(test, covered) : [];
  const segments = rangeSegments.filter((s) => selectedMarkets.includes(s.market)).map((s) => s.id);
  const coveredDays = covered.from ? rangeDays(covered) : 0;
  // Under 2 weeks (a short range, or a file with only a week of data): flag it as an early read.
  const shortRange = coveredDays > 0 && coveredDays < SHORT_DAYS;

  // Only metrics this test actually reports (a file can mix tests with different metrics).
  const testDefs = useMemo(
    () => (test ? metricsWithData(index, test.id, test.variants, test.segments.map((s) => s.id), defs, labelOf) : []),
    [index, test, defs, labelOf],
  );

  // Reflect filters in the URL so a view can be shared/bookmarked.
  useEffect(() => {
    if (!test) return;
    const params = new URLSearchParams();
    params.set("test", test.id);
    if (safeMarket !== ALL) params.set("market", safeMarket);
    if (safeBaseline !== test.variants[0]) params.set("baseline", safeBaseline);
    if (metricSet !== "all") params.set("metrics", metricSet);
    if (safePreset !== "all") params.set("range", safePreset);
    if (safePreset === "custom") {
      params.set("from", custom.from);
      params.set("to", custom.to);
    }
    window.history.replaceState(null, "", `?${params.toString()}`);
  }, [test, safeMarket, safeBaseline, metricSet, safePreset, custom]);

  const visibleDefs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return testDefs.filter((d) => {
      if (metricSet === "required" && !d.required) return false;
      if (metricSet !== "all" && metricSet !== "required" && d.group !== metricSet) return false;
      return !q || d.label.toLowerCase().includes(q) || d.key.includes(q);
    });
  }, [testDefs, metricSet, search]);

  const comparison = useMemo(
    () => (test ? buildComparison(index, test.id, segments, variants, safeBaseline, testDefs, labelOf) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- arrays are derived from the keys below
    [index, test?.id, segments.join(), variants.join(), safeBaseline, testDefs, labelOf],
  );
  const decision = useMemo(
    () => (test && comparison ? buildDecision(index, test.id, test.variants, segments, comparison, safeBaseline, testDefs, labelOf) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- segments are derived from the keys below
    [index, test, comparison, safeBaseline, testDefs, labelOf],
  );
  const verdict = useMemo(
    () =>
      test && testDefs.some((d) => d.key === "conversion_rate")
        ? buildVerdict(goalCells(index, test.id, variants, segments, safeBaseline, CONVERSION, testDefs, labelOf), safeBaseline, CONVERSION)
        : { headline: "No conversion rate in this data.", rates: "", detail: "Add sessions and purchases for each variant to get a winner and a significance test." },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- arrays are derived from the keys below
    [index, test?.id, variants.join(), segments.join(), safeBaseline, testDefs, labelOf],
  );
  // ---- Chart: same numbers as the tables, one colour per variant ----
  const styles = useMemo(() => variantStyles(test?.variants ?? []), [test]);
  const hasConversion = testDefs.some((d) => d.key === "conversion_rate");
  const chartData = useMemo(
    () =>
      test && hasConversion
        ? {
            byMarket: conversionByMarket(index, test.id, variants, rangeSegments, selectedMarkets, testDefs, labelOf),
            overTime: conversionOverTime(index, test.id, variants, rangeSegments, selectedMarkets, testDefs, labelOf),
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- arrays are derived from the keys below
    [index, test?.id, hasConversion, variants.join(), rangeSegments.map((s) => s.id).join(), selectedMarkets.join(), testDefs, labelOf],
  );
  const shownSessions = variants.map((v) => comparison?.sessionsByVariant[v] ?? null);
  const totalSessions = shownSessions.every((n) => n !== null) ? shownSessions.reduce<number>((a, n) => a + (n ?? 0), 0) : null;

  // Also skip a metric the selected markets have no values for.
  const visibleRows = comparison?.rows.filter((r) => visibleDefs.includes(r.def) && r.cells.some((c) => c.value !== null)) ?? [];

  // ---- Actions ----
  /** Market, baseline, variants and dates back to their defaults for a test. */
  function resetFilters(t: TestSummary | undefined) {
    setMarket(ALL);
    setBaseline(t?.variants[0] ?? "");
    setHidden([]);
    setRangePreset("all");
    setCustom({ from: t?.periodStart ?? "", to: t?.periodEnd ?? "" });
  }

  function changeTest(id: string) {
    setTestId(id);
    resetFilters(tests.find((t) => t.id === id));
  }

  // "Clear filters" keeps the chosen test and resets everything else.
  const filtersAreDefault = !!test && safeMarket === ALL && safeBaseline === test.variants[0] && variants.length === test.variants.length && safePreset === "all";

  if (!test || !comparison) return null; // the parent shows the empty state

  return (
    <div className="@container space-y-10">
      {/* Filters: one row on wide screens, wrapping on smaller ones. */}
      <section aria-labelledby="filters-title" className="border-b border-line pb-6">
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 id="filters-title" className="text-sm font-semibold text-ink">Filters</h2>
          <button
            type="button"
            onClick={() => resetFilters(test)}
            disabled={filtersAreDefault}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-ink underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-muted disabled:no-underline disabled:opacity-60"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />
            </svg>
            Clear filters
          </button>
        </div>
        <div className="flex flex-wrap items-end gap-x-4 gap-y-4 @[68rem]:flex-nowrap">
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
            {/* Buttons for a few markets; a dropdown once there are too many to fit the row. */}
            {test.markets.length <= 5 ? (
              <Segmented
                label="Market"
                value={safeMarket}
                onChange={setMarket}
                options={[{ value: ALL, label: "All" }, ...test.markets.map((m) => ({ value: m, label: m }))]}
              />
            ) : (
              <Select
                labelId="market-label"
                className="w-40"
                value={safeMarket}
                onChange={setMarket}
                options={[{ value: ALL, label: `All markets (${test.markets.length})` }, ...test.markets.map((m) => ({ value: m, label: m }))]}
              />
            )}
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
          {/* Dates sit at the right end of the row on wide screens. */}
          <div className="shrink-0 @[60rem]:ml-auto">
            <FieldLabel id="dates-label">Dates</FieldLabel>
            <DateRangePicker
              labelId="dates-label"
              preset={safePreset}
              presets={presets}
              splittable={showDates}
              coveredFor={(r) => coveredRange(test, r)}
              bounds={bounds}
              applied={covered}
              onPreset={setRangePreset}
              onCustom={(r) => {
                setCustom(r);
                setRangePreset("custom");
              }}
            />
          </div>
        </div>
      </section>

      <ResultSection
        test={test}
        marketLabel={marketLabel}
        dates={covered}
        shortRange={shortRange}
        srm={comparison.srm}
        verdict={verdict}
        decision={decision}
        sessions={totalSessions}
        variantCount={{ shown: variants.length, total: test.variants.length }}
        chart={
          chartData && (
            <ConversionChart variants={variants} baseline={safeBaseline} styles={styles} byMarket={chartData.byMarket} overTime={chartData.overTime} />
          )
        }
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
                { value: "all", label: `All metrics (${testDefs.length})` },
                { value: "required", label: "The 8 core metrics" },
                ...GROUP_ORDER.filter((g) => testDefs.some((d) => d.group === g)).map((g) => ({ value: g as MetricSet, label: GROUP_LABELS[g] })),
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
          styles={styles}
        />
      </div>

      <MarketBreakdown
        index={index}
        testId={test.id}
        markets={test.markets}
        segments={rangeSegments}
        variants={variants}
        baseline={safeBaseline}
        defs={testDefs}
        metricKey={breakdownMetric}
        onMetricChange={setBreakdownMetric}
        labelOf={labelOf}
        selected={safeMarket === ALL ? null : safeMarket}
        styles={styles}
      />
    </div>
  );
}
