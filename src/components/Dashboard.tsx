"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { buildIndex, listTests, qualityChecks } from "@/lib/analysis";
import { parseAbCsv } from "@/lib/csv";
import { buildMetricDefinitions, GROUP_ORDER, humanize } from "@/lib/metrics";
import type { DataRow, MetricGroup, ParseIssue } from "@/lib/types";
import { buildComparison } from "@/lib/view-model";
import { ComparisonTable } from "./ComparisonTable";
import { DataPanel, type UploadMode } from "./DataPanel";
import { MarketBreakdown } from "./MarketBreakdown";
import { TestOverview } from "./TestOverview";
import { cx, FieldLabel, Segmented, selectClass } from "./ui";

export interface Dataset {
  rows: DataRow[];
  errors: ParseIssue[];
  warnings: ParseIssue[];
  sourceLabel: string;
}

export interface InitialFilters {
  test?: string;
  market?: string;
  baseline?: string;
  metrics?: string;
}

type MetricSet = "all" | "required" | MetricGroup;
const ALL = "ALL";

export function Dashboard({ initial, initialFilters }: { initial: Dataset; initialFilters: InitialFilters }) {
  const [dataset, setDataset] = useState<Dataset>(initial);
  const [isCustom, setIsCustom] = useState(false);

  // ---- Derived data (memoised: recomputed only when the dataset changes) ----
  const tests = useMemo(() => listTests(dataset.rows), [dataset.rows]);
  const defs = useMemo(() => buildMetricDefinitions(dataset.rows), [dataset.rows]);
  const index = useMemo(() => buildIndex(dataset.rows), [dataset.rows]);
  const quality = useMemo(() => qualityChecks(index, defs), [index, defs]);
  const labelOf = useCallback((k: string) => defs.find((d) => d.key === k)?.label ?? humanize(k), [defs]);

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
  const marketLabel = safeMarket === ALL ? `All markets (${(test?.markets ?? []).join(", ")})` : safeMarket;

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
    return defs.filter((d) => {
      if (metricSet === "required" && !d.required) return false;
      if (metricSet !== "all" && metricSet !== "required" && d.group !== metricSet) return false;
      return !q || d.label.toLowerCase().includes(q) || d.key.includes(q);
    });
  }, [defs, metricSet, search]);

  const comparison = useMemo(
    () => (test ? buildComparison(index, test.id, selectedMarkets, variants, safeBaseline, defs, labelOf) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- arrays are derived from the keys below
    [index, test?.id, selectedMarkets.join(), variants.join(), safeBaseline, defs, labelOf],
  );
  const visibleRows = comparison?.rows.filter((r) => visibleDefs.includes(r.def)) ?? [];

  // ---- Actions ----
  function changeTest(id: string) {
    const next = tests.find((t) => t.id === id);
    setTestId(id);
    setMarket(ALL);
    setBaseline(next?.variants[0] ?? "");
    setHidden([]);
  }

  function toggleVariant(v: string) {
    setHidden((h) => (h.includes(v) ? h.filter((x) => x !== v) : [...h, v]));
  }

  function handleUpload(text: string, fileName: string, mode: UploadMode): string | null {
    const parsed = parseAbCsv(text);
    const prefix = (issues: ParseIssue[]) => issues.map((i) => ({ ...i, message: `[${fileName}] ${i.message}` }));
    if (!parsed.rows.length) {
      return parsed.errors[0]?.message ?? "No valid rows found in that file.";
    }

    if (mode === "replace") {
      setDataset({ rows: parsed.rows, errors: prefix(parsed.errors), warnings: prefix(parsed.warnings), sourceLabel: `Uploaded: ${fileName}` });
    } else {
      // Append: uploaded rows override existing rows with the same test/variant/market/metric.
      const key = (r: DataRow) => [r.testId, r.variant, r.market, r.metric].join("\u0000");
      const merged = new Map(dataset.rows.map((r) => [key(r), r]));
      let overridden = 0;
      for (const r of parsed.rows) {
        if (merged.has(key(r))) overridden++;
        merged.set(key(r), r);
      }
      const notes = overridden ? [{ line: 0, message: `[${fileName}] ${overridden} existing value(s) were replaced by the upload.` }] : [];
      setDataset({
        rows: [...merged.values()],
        errors: [...dataset.errors, ...prefix(parsed.errors)],
        warnings: [...dataset.warnings, ...prefix(parsed.warnings), ...notes],
        sourceLabel: `${dataset.sourceLabel} + ${fileName}`,
      });
    }
    setIsCustom(true);
    return parsed.errors.length ? `Loaded with ${parsed.errors.length} row error(s) — see Data checks.` : null;
  }

  function resetData() {
    setDataset(initial);
    setIsCustom(false);
  }

  const dataPanel = (
    <DataPanel
      sourceLabel={dataset.sourceLabel}
      rowCount={dataset.rows.length}
      metricCount={defs.length}
      isCustom={isCustom}
      errors={dataset.errors}
      warnings={dataset.warnings}
      quality={quality}
      onUpload={handleUpload}
      onReset={resetData}
    />
  );

  if (!test || !comparison) {
    return (
      <div className="space-y-6">
        <p className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted">No test data could be loaded. Upload a CSV below.</p>
        {dataPanel}
      </div>
    );
  }

  const isExample = /example/i.test(test.datasetLabel);

  return (
    <div className="space-y-6">
      {isExample && (
        <p className="rounded-lg border border-warn/30 bg-warn-soft px-4 py-2 text-xs text-warn">
          {test.datasetLabel}
        </p>
      )}

      {/* Filters */}
      <section aria-label="Filters" className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div>
            <FieldLabel htmlFor="test-select">Test</FieldLabel>
            <select id="test-select" className={selectClass} value={test.id} onChange={(e) => changeTest(e.target.value)}>
              {tests.map((t) => (
                <option key={t.id} value={t.id}>{t.name} ({t.id})</option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="baseline-select">Compare against</FieldLabel>
            <select id="baseline-select" className={selectClass} value={safeBaseline} onChange={(e) => setBaseline(e.target.value)}>
              {test.variants.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-4">
          <div>
            <FieldLabel>Market</FieldLabel>
            <Segmented
              label="Market"
              value={safeMarket}
              onChange={setMarket}
              options={[{ value: ALL, label: "All" }, ...test.markets.map((m) => ({ value: m, label: m }))]}
            />
          </div>
          <div>
            <FieldLabel>Variants</FieldLabel>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Variants shown">
              {test.variants.map((v) => {
                const on = v === safeBaseline || !hidden.includes(v);
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={on}
                    disabled={v === safeBaseline}
                    onClick={() => toggleVariant(v)}
                    title={v === safeBaseline ? "The baseline is always shown" : on ? "Hide this variant" : "Show this variant"}
                    className={cx(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:cursor-default",
                      on ? "border-accent/40 bg-accent-soft text-accent" : "border-line text-muted hover:text-ink",
                    )}
                  >
                    {on ? "✓ " : ""}{v}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="min-w-[180px]">
            <FieldLabel htmlFor="metric-set">Metrics</FieldLabel>
            <select id="metric-set" className={selectClass} value={metricSet} onChange={(e) => setMetricSet(e.target.value as MetricSet)}>
              <option value="all">All metrics ({defs.length})</option>
              <option value="required">Required metrics only</option>
              {GROUP_ORDER.filter((g) => defs.some((d) => d.group === g)).map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>
          <div className="min-w-[180px] flex-1">
            <FieldLabel htmlFor="metric-search">Search metrics</FieldLabel>
            <input
              id="metric-search"
              type="search"
              maxLength={60}
              placeholder="e.g. rate, revenue…"
              className={selectClass}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </section>

      <TestOverview test={test} variants={variants} baseline={safeBaseline} comparison={comparison} marketLabel={marketLabel} />

      <ComparisonTable
        rows={visibleRows}
        variants={variants}
        baseline={safeBaseline}
        sessionsByVariant={comparison.sessionsByVariant}
        labelOf={labelOf}
        marketLabel={marketLabel}
      />

      <MarketBreakdown
        index={index}
        testId={test.id}
        markets={test.markets}
        variants={variants}
        baseline={safeBaseline}
        defs={defs}
        metricKey={breakdownMetric}
        onMetricChange={setBreakdownMetric}
        labelOf={labelOf}
      />

      {dataPanel}
    </div>
  );
}
