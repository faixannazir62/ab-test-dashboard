"use client";

import { useEffect, useMemo, useState } from "react";
import { segmentsFor } from "@/lib/analysis";
import { GROUP_LABELS, GROUP_ORDER } from "@/lib/metrics";
import type { MetricGroup } from "@/lib/types";
import { buildComparison, metricsWithData } from "@/lib/view-model";
import { buildDecision } from "@/lib/decision";
import { buildVerdict, CONVERSION, goalCells } from "@/lib/goals";
import { ComparisonTable } from "./ComparisonTable";
import { useData } from "./DataProvider";
import { MarketBreakdown } from "./MarketBreakdown";
import { Select } from "./Select";
import { UploadDialog } from "./UploadDialog";
import { ResultSection } from "./ResultSection";
import { FieldLabel, inputClass, Segmented } from "./ui";

export interface InitialFilters {
  test?: string;
  market?: string;
  baseline?: string;
  metrics?: string;
}

type MetricSet = "all" | "required" | MetricGroup;
const ALL = "ALL";

/**
 * A first visit shows the sample data. If the visitor clears it, the data popup
 * opens; otherwise it's one click away in the filters.
 */
export function Dashboard({ initialFilters }: { initialFilters: InitialFilters }) {
  const { ready, tests } = useData();
  const [uploadOpen, setUploadOpen] = useState(false);
  const empty = tests.length === 0;

  // Open the popup when there is nothing to show (after clearing the data).
  useEffect(() => {
    if (ready && empty) setUploadOpen(true);
  }, [ready, empty]);

  const dialog = <UploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} />;

  if (!ready) {
    return <p className="py-16 text-center text-sm text-muted" aria-live="polite">Loading your data…</p>;
  }

  if (empty) {
    return (
      <>
        <section aria-labelledby="no-data" className="rounded-xl border border-line bg-surface px-6 py-12 text-center">
          <h2 id="no-data" className="text-lg font-semibold text-ink">No test data yet</h2>
          <p className="mx-auto mt-1 max-w-prose text-sm text-muted">Upload a CSV of your A/B test results, or try the sample data, to compare variants side by side.</p>
          <button type="button" onClick={() => setUploadOpen(true)} className="mt-5 rounded-md bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90">
            Upload CSV
          </button>
        </section>
        {dialog}
      </>
    );
  }

  return (
    <>
      <Results initialFilters={initialFilters} onOpenUpload={() => setUploadOpen(true)} />
      {dialog}
    </>
  );
}

function Results({ initialFilters, onOpenUpload }: { initialFilters: InitialFilters; onOpenUpload: () => void }) {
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

  // All of the test's reporting periods are combined.
  const segments = test ? segmentsFor(test, selectedMarkets) : [];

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
    window.history.replaceState(null, "", `?${params.toString()}`);
  }, [test, safeMarket, safeBaseline, metricSet]);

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
  // Also skip a metric the selected markets have no values for.
  const visibleRows = comparison?.rows.filter((r) => visibleDefs.includes(r.def) && r.cells.some((c) => c.value !== null)) ?? [];

  // ---- Actions ----
  function changeTest(id: string) {
    const next = tests.find((t) => t.id === id);
    setTestId(id);
    setMarket(ALL);
    setBaseline(next?.variants[0] ?? "");
    setHidden([]);
  }

  if (!test || !comparison) return null; // the parent shows the empty state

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
        <div className="shrink-0 @[60rem]:ml-auto">
          {/* Spacer label keeps the button aligned with the other controls. */}
          <span aria-hidden="true" className="mb-1.5 block text-xs">&nbsp;</span>
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 13V3.5M6.25 7.25L10 3.5l3.75 3.75" />
              <path d="M3.5 12.5v2.75c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25V12.5" />
            </svg>
            Upload CSV
          </button>
        </div>
      </section>

      <ResultSection
        test={test}
        marketLabel={marketLabel}
        srm={comparison.srm}
        verdict={verdict}
        decision={decision}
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
        />
      </div>

      <MarketBreakdown
        index={index}
        testId={test.id}
        markets={test.markets}
        segments={test.segments}
        variants={variants}
        baseline={safeBaseline}
        defs={testDefs}
        metricKey={breakdownMetric}
        onMetricChange={setBreakdownMetric}
        labelOf={labelOf}
      />
    </div>
  );
}
