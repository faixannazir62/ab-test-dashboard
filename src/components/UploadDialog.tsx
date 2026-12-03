"use client";

import { useEffect, useRef, useState } from "react";
import { listTests } from "@/lib/analysis";
import { MAX_FILE_BYTES } from "@/lib/csv";
import { buildMetricDefinitions } from "@/lib/metrics";
import { useData, type UploadMode } from "./DataProvider";
import { Badge, cx, Segmented } from "./ui";

const MAX_MB = MAX_FILE_BYTES / 1024 / 1024;
const code = "rounded bg-neutral-soft px-1 py-0.5 text-[0.8em] text-ink";

/**
 * The data popup: load the sample data or upload a CSV, with the format notes
 * and data checks. A native <dialog> gives focus trapping and Escape for free.
 */
export function UploadDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { dataset, source, notSaved, sample, defs, quality, loadSample, upload, clear } = useData();
  const [mode, setMode] = useState<UploadMode>("append");
  // "done" adds a "View the results" link that closes the popup.
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string; done?: boolean } | null>(null);
  const hasData = dataset.rows.length > 0;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setMessage(null);
      // Your own files replace the sample by default; further files add to them.
      setMode(source === "upload" ? "append" : "replace");
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- only on open

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setMessage(null);
    try {
      if (!/\.csv$/i.test(file.name)) return setMessage({ tone: "bad", text: `${file.name} isn't a CSV file. Choose a file ending in .csv.` });
      if (file.size > MAX_FILE_BYTES) return setMessage({ tone: "bad", text: `${file.name} is over ${MAX_MB} MB. Split it into smaller files.` });
      const err = upload(await file.text(), file.name, hasData ? mode : "replace");
      // The results update behind the popup; the visitor closes it when ready.
      setMessage(err ? { tone: "bad", text: err } : { tone: "good", text: `Uploaded "${file.name}".`, done: true });
    } catch {
      setMessage({ tone: "bad", text: `${file.name} couldn't be read. Check that it's a plain-text CSV.` });
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const sampleTests = listTests(sample.rows).length;
  const sampleMetrics = buildMetricDefinitions(sample.rows).length;
  const sampleMarkets = new Set(sample.rows.map((r) => r.market)).size;

  const qualityWarnings = quality.filter((q) => q.severity === "warning");
  const qualityInfo = quality.filter((q) => q.severity === "info");
  const warningCount = dataset.warnings.length + qualityWarnings.length;
  const issues = [
    ...dataset.errors.map((e) => ({ tone: "bad" as const, ...e })),
    ...dataset.warnings.map((w) => ({ tone: "warn" as const, ...w })),
    ...qualityWarnings.map((q) => ({ tone: "warn" as const, ...q })),
    ...qualityInfo.map((q) => ({ tone: "neutral" as const, ...q })),
  ];

  const card = "flex flex-col rounded-xl border border-line p-5";

  return (
    <dialog
      ref={ref}
      aria-labelledby="upload-title"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()} // click on the backdrop
      className="m-auto max-h-[min(90vh,52rem)] w-[min(calc(100vw-2rem),46rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-ink shadow-[0_24px_64px_rgba(20,48,42,0.22)] backdrop:bg-ink/40"
    >
      <div className="flex items-start justify-between gap-4 px-6 pt-6">
        <div>
          <h2 id="upload-title" className="text-lg font-semibold">Add your test data</h2>
          <p className="mt-1 text-sm text-muted" aria-live="polite">
            {hasData
              ? `Showing ${dataset.rows.length.toLocaleString()} rows and ${defs.length} metrics from ${dataset.sourceLabel}.`
              : "No data yet. Try the sample data or upload your own CSV."}
          </p>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M5 5l10 10M15 5L5 15" />
          </svg>
        </button>
      </div>

      <div className="grid gap-4 px-6 pt-5 sm:grid-cols-2">
        <section aria-labelledby="sample-title" className={card}>
          <div className="flex items-center gap-2">
            <h3 id="sample-title" className="text-base font-semibold">Use the sample data</h3>
            {source === "sample" && <Badge tone="good">In use</Badge>}
          </div>
          <p className="mt-1.5 flex-1 text-sm text-muted">
            The fictional example from the brief: {sampleTests} tests, {sampleMarkets} markets and {sampleMetrics} metrics. No real customers.
          </p>
          <button
            type="button"
            disabled={!sample.rows.length || source === "sample"}
            onClick={() => {
              loadSample();
              setMessage({ tone: "good", text: "Sample data loaded.", done: true });
            }}
            className="mt-4 self-start rounded-md border border-ink px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40"
          >
            Use sample data
          </button>
        </section>

        <section aria-labelledby="csv-title" className={card}>
          <h3 id="csv-title" className="text-base font-semibold">Upload a CSV</h3>
          <p className="mt-1.5 flex-1 text-sm text-muted">The file stays in this browser and isn&apos;t sent anywhere. Up to {MAX_MB} MB.</p>
          {hasData && (
            <div className="mt-4">
              <Segmented<UploadMode>
                label="What to do with the file"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "append", label: "Add to current" },
                  { value: "replace", label: "Replace current" },
                ]}
              />
            </div>
          )}
          <input ref={inputRef} id="csv-upload" type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => handleFile(e.target.files?.[0])} />
          <label htmlFor="csv-upload" className="mt-4 cursor-pointer self-start rounded-md bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90">
            Choose CSV file
          </label>
        </section>
      </div>

      <div className="px-6">
        {message && (
          <p role="status" className={cx("mt-3 text-sm", message.tone === "good" ? "text-good" : "text-bad")}>
            {message.text}
            {message.done && (
              <>
                {" "}
                <button type="button" onClick={onClose} className="font-semibold underline underline-offset-4 hover:text-ink">
                  View the results.
                </button>
              </>
            )}
          </p>
        )}
        {notSaved && (
          <p role="status" className="mt-3 text-sm text-warn">This browser couldn&apos;t remember the data, so it will be gone after a reload.</p>
        )}
      </div>

      <details className="mx-6 mt-5 border-t border-line pt-4">
        <summary className="cursor-pointer text-sm font-semibold">CSV format and adding a metric</summary>
        <ul className="mt-2 max-w-prose list-disc space-y-2 pl-5 text-sm text-muted">
          <li>
            One row per value: <code className={code}>test_id</code>, <code className={code}>test_name</code>, <code className={code}>variant</code>,{" "}
            <code className={code}>market_group</code>, <code className={code}>period_start</code>, <code className={code}>period_end</code>,{" "}
            <code className={code}>metric</code>, <code className={code}>value</code> and <code className={code}>value_format</code>. A new variant or
            test is just rows with a new name.
          </li>
          <li>
            A new metric is rows with a new <code className={code}>metric</code> name and a <code className={code}>value_format</code> of{" "}
            <code className={code}>integer</code>, <code className={code}>currency_usd</code> or <code className={code}>rate</code>. It appears straight
            away, with no rebuild.
          </li>
          <li>
            Optional columns set its name (<code className={code}>metric_label</code>), direction (<code className={code}>higher_is_better</code>) and how
            markets combine (<code className={code}>aggregation</code>: <code className={code}>sum</code>, <code className={code}>ratio:revenue/sessions</code>{" "}
            or <code className={code}>weighted_mean:purchases</code>).
          </li>
        </ul>
        <a href="/templates/new-metric-template.csv" download className="mt-3 inline-block text-sm font-medium underline underline-offset-4 hover:text-good">
          Download the metric template
        </a>
      </details>

      {hasData && (
        <details className="mx-6 mt-4 border-t border-line pt-4" open={dataset.errors.length > 0 || qualityWarnings.length > 0}>
          <summary className="cursor-pointer text-sm font-semibold">
            <span className="mr-2">Data checks</span>
            {issues.length === 0 && <Badge tone="good">All passed</Badge>}
            {dataset.errors.length > 0 && <Badge tone="bad">{dataset.errors.length === 1 ? "1 error" : `${dataset.errors.length} errors`}</Badge>}{" "}
            {warningCount > 0 && <Badge tone="warn">{warningCount === 1 ? "1 warning" : `${warningCount} warnings`}</Badge>}{" "}
            {qualityInfo.length > 0 && <Badge>{qualityInfo.length === 1 ? "1 note" : `${qualityInfo.length} notes`}</Badge>}
          </summary>
          <p className="mt-2 max-w-prose text-sm text-muted">
            Every row is checked for missing columns, bad numbers and dates, duplicates and out-of-range rates. Conversion rate, AOV and revenue per
            visitor are recalculated from purchases, revenue and sessions and compared with the file, and the funnel order is checked.
          </p>
          {issues.length > 0 && (
            <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto text-sm">
              {issues.slice(0, 200).map((i, n) => (
                <li key={n} className={i.tone === "bad" ? "text-bad" : i.tone === "warn" ? "text-warn" : "text-muted"}>
                  {i.line > 0 && <span className="font-medium">Line {i.line}: </span>}
                  {i.message}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}

      <div className="mt-6 flex items-center justify-between gap-3 border-t border-line px-6 py-4">
        {hasData ? (
          <button
            type="button"
            onClick={() => {
              clear();
              setMessage(null);
            }}
            className="rounded-md px-3 py-2 text-sm font-semibold text-bad hover:bg-bad-soft">
            Clear data
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onClose}
          className={cx("rounded-md px-4 py-2 text-sm font-semibold", hasData ? "bg-ink text-white hover:bg-ink/90" : "text-ink hover:bg-canvas")}
        >
          {hasData ? "View results" : "Close"}
        </button>
      </div>
    </dialog>
  );
}
