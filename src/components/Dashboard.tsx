"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { buildIndex, listTests, qualityChecks } from "@/lib/analysis";
import { parseAbCsv } from "@/lib/csv";
import { buildMetricDefinitions, GROUP_LABELS, GROUP_ORDER, humanize } from "@/lib/metrics";
import type { DataRow, MetricGroup, ParseIssue } from "@/lib/types";
import { buildComparison } from "@/lib/view-model";
import { ComparisonTable } from "./ComparisonTable";
import { DataPanel, type UploadMode } from "./DataPanel";
import { MarketBreakdown } from "./MarketBreakdown";
import { VerdictHero } from "./VerdictHero";
import { cx, FieldLabel, inputClass, Segmented } from "./ui";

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
  const marketLabel = safeMarket === ALL ? `All markets: ${(test?.markets ?? []).join(", ")}` : `${safeMarket} only`;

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
        <div className="rounded-xl border border-line bg-surface p-8">
          <h2 className="text-lg font-semibold text-ink">No test results to show</h2>
          <p className="mt-1 max-w-prose text-sm text-muted">The data file couldn&apos;t be read or has no valid rows. Upload a CSV below to see results.</p>
        </div>
        {dataPanel}
      </div>
    );
  }

  return (
    <div className="space-y-10">
      {/* Filters: a toolbar, so the verdict below always reflects them. */}
      <section aria-label="Filters" className="flex flex-wrap items-end gap-x-6 gap-y-4 border-b border-line pb-6">
        <div className="w-full min-w-0 sm:w-auto sm:min-w-[22rem] sm:flex-1">
          <FieldLabel htmlFor="test-select">Test</FieldLabel>
          <select id="test-select" className={inputClass} value={test.id} onChange={(e) => changeTest(e.target.value)}>
            {tests.map((t) => (
              <option key={t.id} value={t.id}>{t.name} ({t.id})</option>
            ))}
          </select>
        </div>
        <div>
          <FieldLabel id="market-label">Market</FieldLabel>
          <Segmented
            label="Market"
            value={safeMarket}
            onChange={setMarket}
            options={[{ value: ALL, label: "All" }, ...test.markets.map((m) => ({ value: m, label: m }))]}
          />
        </div>
        <div className="min-w-[10rem]">
          <FieldLabel htmlFor="baseline-select">Compare with</FieldLabel>
          <select id="baseline-select" className={inputClass} value={safeBaseline} onChange={(e) => setBaseline(e.target.value)}>
            {test.variants.map((v) => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
        </div>
        {test.variants.length > 2 && (
          <div>
            <FieldLabel id="variants-label">Show variants</FieldLabel>
            <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="variants-label">
              {test.variants.map((v) => {
                const on = v === safeBaseline || !hidden.includes(v);
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={on}
                    disabled={v === safeBaseline}
                    onClick={() => toggleVariant(v)}
                    className={cx(
                      "inline-flex items-center gap-1.5 rounded-md border bg-surface px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-default",
                      on ? "border-ink text-ink" : "border-line-strong text-muted hover:text-ink",
                    )}
                  >
                    <span aria-hidden="true" className={cx("grid h-3.5 w-3.5 place-items-center rounded-sm border text-[0.6rem] leading-none", on ? "border-ink bg-ink text-white" : "border-line-strong")}>
                      {on ? "✓" : ""}
                    </span>
                    {v}
                    {v === safeBaseline && <span className="text-xs font-normal text-muted">(always shown)</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <VerdictHero test={test} baseline={safeBaseline} comparison={comparison} marketLabel={marketLabel} />

      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[12rem]">
            <FieldLabel htmlFor="metric-set">Metric group</FieldLabel>
            <select id="metric-set" className={inputClass} value={metricSet} onChange={(e) => setMetricSet(e.target.value as MetricSet)}>
              <option value="all">All metrics ({defs.length})</option>
              <option value="required">The 8 core metrics</option>
              {GROUP_ORDER.filter((g) => defs.some((d) => d.group === g)).map((g) => (
                <option key={g} value={g}>{GROUP_LABELS[g]}</option>
              ))}
            </select>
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
