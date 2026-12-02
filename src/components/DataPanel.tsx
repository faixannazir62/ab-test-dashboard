"use client";

import { useRef, useState } from "react";
import { MAX_FILE_BYTES } from "@/lib/csv";
import type { ParseIssue } from "@/lib/types";
import { Badge, Card, CardHeader, cx, Segmented } from "./ui";

export type UploadMode = "replace" | "append";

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

export function DataPanel({ sourceLabel, rowCount, metricCount, isCustom, errors, warnings, quality, onUpload, onReset }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<UploadMode>("append");
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setMessage(null);
    if (!/\.csv$/i.test(file.name)) return setMessage({ tone: "bad", text: "Please choose a .csv file." });
    if (file.size > MAX_FILE_BYTES) return setMessage({ tone: "bad", text: `File is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.` });
    try {
      const err = onUpload(await file.text(), file.name, mode);
      setMessage(err ? { tone: "bad", text: err } : { tone: "good", text: `Loaded ${file.name}.` });
    } catch {
      setMessage({ tone: "bad", text: "Could not read that file." });
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const qualityWarnings = quality.filter((q) => q.severity === "warning");
  const qualityInfo = quality.filter((q) => q.severity === "info");
  const allIssues = [
    ...errors.map((e) => ({ tone: "bad" as const, ...e })),
    ...warnings.map((w) => ({ tone: "warn" as const, ...w })),
    ...qualityWarnings.map((q) => ({ tone: "warn" as const, ...q })),
    ...qualityInfo.map((q) => ({ tone: "neutral" as const, ...q })),
  ];

  return (
    <Card>
      <CardHeader
        title="Data & metrics"
        subtitle={<>Source: <span className="font-medium text-ink">{sourceLabel}</span> · {rowCount.toLocaleString()} rows · {metricCount} metrics</>}
        actions={isCustom ? <button type="button" onClick={onReset} className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-canvas">Reset to server data</button> : undefined}
      />
      <div className="grid gap-6 p-5 lg:grid-cols-2">
        <div className="space-y-3">
          <h3 className="text-xs font-semibold text-ink">Add metrics or data — no rebuild needed</h3>
          <ol className="list-decimal space-y-1.5 pl-4 text-xs text-muted">
            <li>Add rows to the CSV with a new <code className="rounded bg-neutral-soft px-1">metric</code> key (snake_case) and a <code className="rounded bg-neutral-soft px-1">value_format</code> of <code className="rounded bg-neutral-soft px-1">integer</code>, <code className="rounded bg-neutral-soft px-1">currency_usd</code> or <code className="rounded bg-neutral-soft px-1">rate</code>.</li>
            <li>The dashboard discovers it automatically, formats it, and places it under <em>Additional</em>.</li>
            <li>Optional columns: <code className="rounded bg-neutral-soft px-1">metric_label</code>, <code className="rounded bg-neutral-soft px-1">higher_is_better</code>, and <code className="rounded bg-neutral-soft px-1">aggregation</code> (<code>sum</code>, <code>ratio:revenue/sessions</code>, <code>weighted_mean:purchases</code>).</li>
            <li>Update the server file or the <code className="rounded bg-neutral-soft px-1">DATA_CSV_URL</code> sheet (picked up within 60 s), or upload a CSV below to preview instantly.</li>
          </ol>
          <a href="/templates/new-metric-template.csv" download className="inline-block text-xs font-medium text-accent hover:underline">
            Download a new-metric template CSV
          </a>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-semibold text-ink">Upload a CSV (processed only in your browser)</h3>
          <Segmented<UploadMode>
            label="Upload mode"
            value={mode}
            onChange={setMode}
            options={[
              { value: "append", label: "Add rows to current data" },
              { value: "replace", label: "Replace all data" },
            ]}
          />
          <div>
            <input
              ref={inputRef}
              id="csv-upload"
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <label
              htmlFor="csv-upload"
              className="inline-flex cursor-pointer items-center rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-accent/90 focus-within:outline-2"
            >
              Choose CSV file…
            </label>
            <span className="ml-3 text-[11px] text-muted">Max {MAX_FILE_BYTES / 1024 / 1024} MB</span>
          </div>
          {message && <p role="status" className={cx("text-xs", message.tone === "good" ? "text-good" : "text-bad")}>{message.text}</p>}
        </div>
      </div>

      <details className="border-t border-line px-5 py-3" open={errors.length > 0 || qualityWarnings.length > 0}>
        <summary className="cursor-pointer text-xs font-semibold text-ink">
          Data checks{" "}
          {allIssues.length === 0 ? (
            <Badge tone="good">All checks passed</Badge>
          ) : (
            <>
              {errors.length > 0 && <Badge tone="bad">{errors.length} error(s)</Badge>}{" "}
              {warnings.length + qualityWarnings.length > 0 && <Badge tone="warn">{warnings.length + qualityWarnings.length} warning(s)</Badge>}{" "}
              {qualityInfo.length > 0 && <Badge>{qualityInfo.length} note(s)</Badge>}
            </>
          )}
        </summary>
        <p className="mt-2 text-xs text-muted">
          Every row is validated (columns, numbers, dates, duplicates, rate range). Reported conversion rate, AOV and revenue per visitor are re-derived from
          purchases, revenue and sessions and compared; the funnel order is checked too.
        </p>
        {allIssues.length > 0 && (
          <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-xs">
            {allIssues.slice(0, 200).map((i, n) => (
              <li key={n} className={cx(i.tone === "bad" ? "text-bad" : i.tone === "warn" ? "text-warn" : "text-muted")}>
                {i.line > 0 && <span className="font-mono">Line {i.line}: </span>}
                {i.message}
              </li>
            ))}
          </ul>
        )}
      </details>
    </Card>
  );
}
