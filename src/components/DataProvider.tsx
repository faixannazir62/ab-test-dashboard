"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { buildIndex, listTests, qualityChecks, type DataIndex, type TestSummary } from "@/lib/analysis";
import { overlapWarnings } from "@/lib/csv";
import { buildMetricDefinitions, humanize } from "@/lib/metrics";
import { parseInBackground, type OnProgress } from "@/lib/parse-in-background";
import { readStored, writeStored, type SavedIn, type Stored, type UploadMode } from "@/lib/storage";
import type { DataRow, MetricDefinition, ParseIssue, ParseResult } from "@/lib/types";

export interface Dataset {
  rows: DataRow[];
  errors: ParseIssue[];
  warnings: ParseIssue[];
  sourceLabel: string;
}

export type { UploadMode } from "@/lib/storage";
export type DataSource = "none" | "sample" | "upload";

const EMPTY: Dataset = { rows: [], errors: [], warnings: [], sourceLabel: "" };

interface DataContextValue {
  /** False until the browser's saved data has been read (avoids a flash of the empty state). */
  ready: boolean;
  /** 0 to 1 while saved data is being restored after a reload; null otherwise. */
  restoring: number | null;
  dataset: Dataset;
  source: DataSource;
  /** Where the data was saved, or null when the browser refused (it will be gone after a reload). */
  savedIn: SavedIn | "not-yet";
  sample: Dataset;
  tests: TestSummary[];
  defs: MetricDefinition[];
  index: DataIndex;
  quality: ReturnType<typeof qualityChecks>;
  labelOf: (key: string) => string;
  loadSample: () => void;
  /** Resolves to an error message, or null when the upload worked. */
  upload: (text: string, fileName: string, mode: UploadMode, onProgress?: OnProgress) => Promise<string | null>;
  clear: () => void;
}

const DataContext = createContext<DataContextValue | null>(null);

/** Apply one parsed CSV to the current data. Pure, so saved uploads replay identically. */
function applyUpload(current: Dataset, parsed: ParseResult, fileName: string, mode: UploadMode): { dataset: Dataset; errorCount: number } | { error: string } {
  const prefix = (issues: ParseIssue[]) => issues.map((i) => ({ ...i, message: `[${fileName}] ${i.message}` }));
  if (!parsed.rows.length) return { error: parsed.errors[0]?.message ?? "No valid rows found in that file." };

  if (mode === "replace" || !current.rows.length) {
    return {
      dataset: { rows: parsed.rows, errors: prefix(parsed.errors), warnings: prefix(parsed.warnings), sourceLabel: fileName },
      errorCount: parsed.errors.length,
    };
  }
  // Add: uploaded rows override existing rows with the same test/variant/market/metric/period.
  const key = (r: DataRow) => [r.testId, r.variant, r.market, r.metric, r.periodStart, r.periodEnd].join("\u0000");
  const merged = new Map(current.rows.map((r) => [key(r), r]));
  let overridden = 0;
  for (const r of parsed.rows) {
    if (merged.has(key(r))) overridden++;
    merged.set(key(r), r);
  }
  const rows = [...merged.values()];
  const notes = overridden ? [{ line: 0, message: `[${fileName}] ${overridden} existing value(s) were replaced by the upload.` }] : [];
  // Check the combined data too: an uploaded period may overlap one already loaded.
  const overlaps = overlapWarnings(rows).map((w) => ({ ...w, message: `[combined data] ${w.message}` }));
  return {
    dataset: {
      rows,
      errors: [...current.errors, ...prefix(parsed.errors)],
      warnings: [...current.warnings, ...prefix(parsed.warnings), ...notes, ...overlaps],
      sourceLabel: `${current.sourceLabel} + ${fileName}`,
    },
    errorCount: parsed.errors.length,
  };
}

/**
 * Holds the dashboard's data. A first visit shows the sample data; the visitor
 * can upload CSVs or clear it. Uploads never leave the browser: the last choice is
 * remembered in this browser's storage so a reload keeps the results.
 */
export function DataProvider({ sample, children }: { sample: Dataset; children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [dataset, setDataset] = useState<Dataset>(EMPTY);
  const [stored, setStored] = useState<Stored>({ base: "none", uploads: [] });
  const [savedIn, setSavedIn] = useState<SavedIn | "not-yet">("not-yet");

  // Restore the last data used in this browser, re-checking every saved file in the background.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await readStored();
      if (cancelled) return;
      if (!saved) {
        // First visit: show the sample data straight away (not saved, so the
        // browser only remembers choices the visitor actually made).
        setDataset(sample);
        setStored({ base: "sample", uploads: [] });
        setReady(true);
        return;
      }
      let data = saved.base === "sample" ? sample : EMPTY;
      const n = saved.uploads.length;
      if (n) setRestoring(0);
      for (const [i, u] of saved.uploads.entries()) {
        const parsed = await parseInBackground(u.text, (f) => !cancelled && setRestoring((i + f) / n));
        if (cancelled) return;
        const r = applyUpload(data, parsed, u.name, u.mode);
        if ("dataset" in r) data = r.dataset;
      }
      setDataset(data);
      setStored(saved);
      setRestoring(null);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [sample]);

  const persist = useCallback(async (next: Stored) => {
    setStored(next);
    setSavedIn(await writeStored(next));
  }, []);

  const loadSample = useCallback(() => {
    setDataset(sample);
    void persist({ base: "sample", uploads: [] });
  }, [sample, persist]);

  const upload = useCallback(
    async (text: string, fileName: string, mode: UploadMode, onProgress?: OnProgress): Promise<string | null> => {
      const parsed = await parseInBackground(text, onProgress);
      const r = applyUpload(dataset, parsed, fileName, mode);
      if ("error" in r) return r.error;
      setDataset(r.dataset);
      const entry = { name: fileName, mode, text };
      await persist(mode === "replace" || !dataset.rows.length ? { base: "none", uploads: [entry] } : { ...stored, uploads: [...stored.uploads, entry] });
      return r.errorCount ? `Uploaded with ${r.errorCount} row error(s). See Data checks.` : null;
    },
    [dataset, stored, persist],
  );

  const clear = useCallback(() => {
    // Saved as an explicit "no data" choice, so a reload doesn't bring the sample back.
    setDataset(EMPTY);
    void persist({ base: "none", uploads: [] });
  }, [persist]);

  const source: DataSource = !dataset.rows.length ? "none" : stored.uploads.length ? "upload" : "sample";

  // Derived data is memoised: recomputed only when the rows change.
  const tests = useMemo(() => listTests(dataset.rows), [dataset.rows]);
  const defs = useMemo(() => buildMetricDefinitions(dataset.rows), [dataset.rows]);
  const index = useMemo(() => buildIndex(dataset.rows), [dataset.rows]);
  const quality = useMemo(() => qualityChecks(index, defs), [index, defs]);
  const labelOf = useCallback((k: string) => defs.find((d) => d.key === k)?.label ?? humanize(k), [defs]);

  const value = useMemo(
    () => ({ ready, restoring, dataset, source, savedIn, sample, tests, defs, index, quality, labelOf, loadSample, upload, clear }),
    [ready, restoring, dataset, source, savedIn, sample, tests, defs, index, quality, labelOf, loadSample, upload, clear],
  );
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used inside <DataProvider>.");
  return ctx;
}
