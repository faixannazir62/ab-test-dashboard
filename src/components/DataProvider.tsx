"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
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
export type DataSource = "none" | "sample" | "upload";

/** What is remembered in this browser: raw CSV text, re-checked on every load. */
interface Stored {
  base: "none" | "sample";
  uploads: Array<{ name: string; mode: UploadMode; text: string }>;
}

const STORAGE_KEY = "ab-dashboard:data:v1";
const EMPTY: Dataset = { rows: [], errors: [], warnings: [], sourceLabel: "" };

interface DataContextValue {
  /** False until the browser's saved data has been read (avoids a flash of the empty state). */
  ready: boolean;
  dataset: Dataset;
  source: DataSource;
  /** Set when the data couldn't be remembered (e.g. browser storage is full or blocked). */
  notSaved: boolean;
  sample: Dataset;
  tests: TestSummary[];
  defs: MetricDefinition[];
  index: DataIndex;
  quality: ReturnType<typeof qualityChecks>;
  labelOf: (key: string) => string;
  loadSample: () => void;
  /** Returns an error message, or null when the upload worked. */
  upload: (text: string, fileName: string, mode: UploadMode) => string | null;
  clear: () => void;
}

const DataContext = createContext<DataContextValue | null>(null);

/** Apply one uploaded CSV to the current data. Pure, so saved uploads replay identically. */
function applyUpload(current: Dataset, text: string, fileName: string, mode: UploadMode): { dataset: Dataset; errorCount: number } | { error: string } {
  const parsed = parseAbCsv(text);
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

function readStored(): Stored | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Stored;
    // Shape check only: the CSV text itself goes through full validation again.
    if ((v.base !== "none" && v.base !== "sample") || !Array.isArray(v.uploads)) return null;
    const ok = v.uploads.every((u) => typeof u?.name === "string" && typeof u?.text === "string" && (u.mode === "replace" || u.mode === "append"));
    return ok ? v : null;
  } catch {
    return null;
  }
}

/** Returns false if the browser refused to save (full, blocked, private mode). */
function writeStored(v: Stored | null): boolean {
  try {
    if (v) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
    else window.localStorage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* storage unavailable */
    }
    return false;
  }
}

/**
 * Holds the dashboard's data. A first visit shows the sample data; the visitor
 * can upload CSVs or clear it. Uploads never leave the browser: the last choice is
 * remembered in this browser's storage so a reload keeps the results.
 */
export function DataProvider({ sample, children }: { sample: Dataset; children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [dataset, setDataset] = useState<Dataset>(EMPTY);
  const [stored, setStored] = useState<Stored>({ base: "none", uploads: [] });
  const [notSaved, setNotSaved] = useState(false);

  // Restore the last data used in this browser, re-validating every saved file.
  useEffect(() => {
    const saved = readStored();
    if (saved) {
      let data = saved.base === "sample" ? sample : EMPTY;
      for (const u of saved.uploads) {
        const r = applyUpload(data, u.text, u.name, u.mode);
        if ("dataset" in r) data = r.dataset;
      }
      setDataset(data);
      setStored(saved);
    } else {
      // First visit: show the sample data straight away (not saved, so the
      // browser only remembers choices the visitor actually made).
      setDataset(sample);
      setStored({ base: "sample", uploads: [] });
    }
    setReady(true);
  }, [sample]);

  const persist = useCallback((next: Stored) => {
    setStored(next);
    setNotSaved(!writeStored(next));
  }, []);

  const loadSample = useCallback(() => {
    setDataset(sample);
    persist({ base: "sample", uploads: [] });
  }, [sample, persist]);

  const upload = useCallback(
    (text: string, fileName: string, mode: UploadMode): string | null => {
      const r = applyUpload(dataset, text, fileName, mode);
      if ("error" in r) return r.error;
      setDataset(r.dataset);
      const entry = { name: fileName, mode, text };
      persist(mode === "replace" || !dataset.rows.length ? { base: "none", uploads: [entry] } : { ...stored, uploads: [...stored.uploads, entry] });
      return r.errorCount ? `Uploaded with ${r.errorCount} row error(s). See Data checks.` : null;
    },
    [dataset, stored, persist],
  );

  const clear = useCallback(() => {
    // Saved as an explicit "no data" choice, so a reload doesn't bring the sample back.
    setDataset(EMPTY);
    persist({ base: "none", uploads: [] });
  }, [persist]);

  const source: DataSource = !dataset.rows.length ? "none" : stored.uploads.length ? "upload" : "sample";

  // Derived data is memoised: recomputed only when the rows change.
  const tests = useMemo(() => listTests(dataset.rows), [dataset.rows]);
  const defs = useMemo(() => buildMetricDefinitions(dataset.rows), [dataset.rows]);
  const index = useMemo(() => buildIndex(dataset.rows), [dataset.rows]);
  const quality = useMemo(() => qualityChecks(index, defs), [index, defs]);
  const labelOf = useCallback((k: string) => defs.find((d) => d.key === k)?.label ?? humanize(k), [defs]);

  const value = useMemo(
    () => ({ ready, dataset, source, notSaved, sample, tests, defs, index, quality, labelOf, loadSample, upload, clear }),
    [ready, dataset, source, notSaved, sample, tests, defs, index, quality, labelOf, loadSample, upload, clear],
  );
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used inside <DataProvider>.");
  return ctx;
}
