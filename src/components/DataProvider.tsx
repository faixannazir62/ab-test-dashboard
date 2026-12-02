"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { buildIndex, listTests, qualityChecks, type DataIndex, type TestSummary } from "@/lib/analysis";
import { overlapWarnings, parseAbCsv } from "@/lib/csv";
import { buildMetricDefinitions, humanize } from "@/lib/metrics";
import type { DataRow, MetricDefinition, ParseIssue } from "@/lib/types";

export interface Dataset {
  rows: DataRow[];
  errors: ParseIssue[];
  warnings: ParseIssue[];
  sourceLabel: string;
}

export type UploadMode = "replace" | "append";

interface DataContextValue {
  dataset: Dataset;
  /** True once a CSV has been uploaded in this browser tab. */
  isCustom: boolean;
  tests: TestSummary[];
  defs: MetricDefinition[];
  index: DataIndex;
  quality: ReturnType<typeof qualityChecks>;
  labelOf: (key: string) => string;
  /** Returns an error message, or null when the upload worked. */
  upload: (text: string, fileName: string, mode: UploadMode) => string | null;
  reset: () => void;
}

const DataContext = createContext<DataContextValue | null>(null);

/**
 * Holds the dataset for every page, so a CSV uploaded on the Upload CSV page
 * shows on the dashboard. Uploads live only in this tab's memory: they are
 * never sent to the server and are gone after a reload.
 */
export function DataProvider({ initial, children }: { initial: Dataset; children: ReactNode }) {
  const [dataset, setDataset] = useState<Dataset>(initial);
  const [isCustom, setIsCustom] = useState(false);

  // Derived data is memoised: recomputed only when the rows change.
  const tests = useMemo(() => listTests(dataset.rows), [dataset.rows]);
  const defs = useMemo(() => buildMetricDefinitions(dataset.rows), [dataset.rows]);
  const index = useMemo(() => buildIndex(dataset.rows), [dataset.rows]);
  const quality = useMemo(() => qualityChecks(index, defs), [index, defs]);
  const labelOf = useCallback((k: string) => defs.find((d) => d.key === k)?.label ?? humanize(k), [defs]);

  const upload = useCallback(
    (text: string, fileName: string, mode: UploadMode): string | null => {
      const parsed = parseAbCsv(text);
      const prefix = (issues: ParseIssue[]) => issues.map((i) => ({ ...i, message: `[${fileName}] ${i.message}` }));
      if (!parsed.rows.length) return parsed.errors[0]?.message ?? "No valid rows found in that file.";

      if (mode === "replace") {
        setDataset({ rows: parsed.rows, errors: prefix(parsed.errors), warnings: prefix(parsed.warnings), sourceLabel: `Uploaded: ${fileName}` });
      } else {
        // Append: uploaded rows override existing rows with the same test/variant/market/metric/period.
        // Rows for new dates are added alongside the existing ones.
        const key = (r: DataRow) => [r.testId, r.variant, r.market, r.metric, r.periodStart, r.periodEnd].join("\u0000");
        const merged = new Map(dataset.rows.map((r) => [key(r), r]));
        let overridden = 0;
        for (const r of parsed.rows) {
          if (merged.has(key(r))) overridden++;
          merged.set(key(r), r);
        }
        const rows = [...merged.values()];
        const notes = overridden ? [{ line: 0, message: `[${fileName}] ${overridden} existing value(s) were replaced by the upload.` }] : [];
        // Check the combined data too: an uploaded period may overlap one already loaded.
        const overlaps = overlapWarnings(rows).map((w) => ({ ...w, message: `[combined data] ${w.message}` }));
        setDataset({
          rows,
          errors: [...dataset.errors, ...prefix(parsed.errors)],
          warnings: [...dataset.warnings, ...prefix(parsed.warnings), ...notes, ...overlaps],
          sourceLabel: `${dataset.sourceLabel} + ${fileName}`,
        });
      }
      setIsCustom(true);
      return parsed.errors.length ? `Uploaded with ${parsed.errors.length} row error(s). See Data checks below.` : null;
    },
    [dataset],
  );

  const reset = useCallback(() => {
    setDataset(initial);
    setIsCustom(false);
  }, [initial]);

  const value = useMemo(
    () => ({ dataset, isCustom, tests, defs, index, quality, labelOf, upload, reset }),
    [dataset, isCustom, tests, defs, index, quality, labelOf, upload, reset],
  );
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used inside <DataProvider>.");
  return ctx;
}
