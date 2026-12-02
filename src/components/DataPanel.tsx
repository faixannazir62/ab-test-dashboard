"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { MAX_FILE_BYTES } from "@/lib/csv";
import type { ParseIssue } from "@/lib/types";
import type { UploadMode } from "./DataProvider";
import { Badge, cx, Panel, PanelHeader, Segmented } from "./ui";

interface Props {
  sourceLabel: string;
  rowCount: number;
  metricCount: number;
  isCustom: boolean;
  errors: ParseIssue[];
  warnings: ParseIssue[];
  quality: Array<ParseIssue & { severity: "warning" | "info" }>;
  onUpload: (text: string, fileName: string, mode: UploadMode) => string | null;
  onReset: () => void;
}

const MAX_MB = MAX_FILE_BYTES / 1024 / 1024;
const code = "rounded bg-neutral-soft px-1 py-0.5 text-[0.8em] text-ink";

export function DataPanel({ sourceLabel, rowCount, metricCount, isCustom, errors, warnings, quality, onUpload, onReset }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<UploadMode>("append");
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setMessage(null);
    if (!/\.csv$/i.test(file.name)) return setMessage({ tone: "bad", text: `${file.name} isn't a CSV file. Choose a file ending in .csv.` });
    if (file.size > MAX_FILE_BYTES) return setMessage({ tone: "bad", text: `${file.name} is over ${MAX_MB} MB. Split it into smaller files.` });
    try {
      const err = onUpload(await file.text(), file.name, mode);
      setMessage(err ? { tone: "bad", text: err } : { tone: "good", text: `Uploaded ${file.name}.` });
    } catch {
      setMessage({ tone: "bad", text: `${file.name} couldn't be read. Check that it's a plain-text CSV.` });
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const qualityWarnings = quality.filter((q) => q.severity === "warning");
  const qualityInfo = quality.filter((q) => q.severity === "info");
  const warningCount = warnings.length + qualityWarnings.length;
  const issues = [
    ...errors.map((e) => ({ tone: "bad" as const, ...e })),
    ...warnings.map((w) => ({ tone: "warn" as const, ...w })),
    ...qualityWarnings.map((q) => ({ tone: "warn" as const, ...q })),
    ...qualityInfo.map((q) => ({ tone: "neutral" as const, ...q })),
  ];

  return (
    <Panel labelledBy="data">
      <PanelHeader
        id="data"
        title="Data and metrics"
        subtitle={`${rowCount.toLocaleString()} rows and ${metricCount} metrics from ${sourceLabel}.`}
        actions={
          isCustom ? (
            <button type="button" onClick={onReset} className="rounded-md border border-line-strong px-3 py-1.5 text-sm font-medium text-ink hover:bg-canvas">
              Use original data
            </button>
          ) : undefined
        }
      />
      <div className="grid gap-8 border-t border-line p-5 lg:grid-cols-2">
        <div>
          <h3 className="text-base font-semibold text-ink">Add data or a metric</h3>
          <ul className="mt-2 max-w-prose list-disc space-y-2 pl-5 text-sm text-muted">
            <li>
              Add new dates as new rows with their own <code className={code}>period_start</code> and <code className={code}>period_end</code>{" "}
              (for example one row per week). Periods for the same metric must not overlap. The date filter then combines only the periods you choose.
            </li>
            <li>
              Add rows to the CSV with a new <code className={code}>metric</code> name and a <code className={code}>value_format</code> of{" "}
              <code className={code}>integer</code>, <code className={code}>currency_usd</code> or <code className={code}>rate</code>. It appears here
              on the next page load, with no rebuild.
            </li>
            <li>
              Optional columns set its name (<code className={code}>metric_label</code>), direction (<code className={code}>higher_is_better</code>) and
              how markets combine (<code className={code}>aggregation</code>: <code className={code}>sum</code>,{" "}
              <code className={code}>ratio:revenue/sessions</code> or <code className={code}>weighted_mean:purchases</code>).
            </li>
          </ul>
          <a href="/templates/new-metric-template.csv" download className="mt-3 inline-block text-sm font-medium text-ink underline underline-offset-4 hover:text-good">
            Download the metric template
          </a>
          <a href="/templates/weekly-example.csv" download className="ml-5 mt-3 inline-block text-sm font-medium text-ink underline underline-offset-4 hover:text-good">
            Download weekly example data
          </a>
        </div>

        <div>
          <h3 className="text-base font-semibold text-ink">Try a CSV here</h3>
          <p className="mt-2 max-w-prose text-sm text-muted">The file stays in your browser and isn&apos;t saved. Up to {MAX_MB} MB.</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Segmented<UploadMode>
              label="What to do with the file"
              value={mode}
              onChange={setMode}
              options={[
                { value: "append", label: "Add to current data" },
                { value: "replace", label: "Replace current data" },
              ]}
            />
            <input ref={inputRef} id="csv-upload" type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => handleFile(e.target.files?.[0])} />
            <label htmlFor="csv-upload" className="cursor-pointer rounded-md bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90">
              Upload CSV
            </label>
          </div>
          {message && (
            <p role="status" className={cx("mt-2 text-sm", message.tone === "good" ? "text-good" : "text-bad")}>
              {message.text}
              {message.tone === "good" && (
                <>
                  {" "}
                  <Link href="/" className="font-medium text-ink underline underline-offset-4">
                    View the dashboard
                  </Link>
                </>
              )}
            </p>
          )}
        </div>
      </div>

      <details className="border-t border-line px-5 py-4" open={errors.length > 0 || qualityWarnings.length > 0}>
        <summary className="cursor-pointer text-sm font-semibold text-ink">
          <span className="mr-2">Data checks</span>
          {issues.length === 0 && <Badge tone="good">All passed</Badge>}
          {errors.length > 0 && <Badge tone="bad">{errors.length === 1 ? "1 error" : `${errors.length} errors`}</Badge>}{" "}
          {warningCount > 0 && <Badge tone="warn">{warningCount === 1 ? "1 warning" : `${warningCount} warnings`}</Badge>}{" "}
          {qualityInfo.length > 0 && <Badge>{qualityInfo.length === 1 ? "1 note" : `${qualityInfo.length} notes`}</Badge>}
        </summary>
        <p className="mt-2 max-w-prose text-sm text-muted">
          Every row is checked for missing columns, bad numbers and dates, duplicates and out-of-range rates. Conversion rate, AOV and revenue per
          visitor are recalculated from purchases, revenue and sessions and compared with the file, and the funnel order is checked.
        </p>
        {issues.length > 0 && (
          <ul className="mt-3 max-h-56 space-y-1 overflow-y-auto text-sm">
            {issues.slice(0, 200).map((i, n) => (
              <li key={n} className={i.tone === "bad" ? "text-bad" : i.tone === "warn" ? "text-warn" : "text-muted"}>
                {i.line > 0 && <span className="font-medium">Line {i.line}: </span>}
                {i.message}
              </li>
            ))}
          </ul>
        )}
      </details>
    </Panel>
  );
}
