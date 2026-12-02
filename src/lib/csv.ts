import Papa from "papaparse";
import type { DataRow, ParseIssue, ParseResult, ValueFormat } from "./types";

/** Hard limits so a malformed or hostile file cannot freeze the browser/server. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_ROWS = 50_000;
const MAX_FIELD_LENGTH = 300;

export const REQUIRED_COLUMNS = [
  "test_id",
  "test_name",
  "variant",
  "market_group",
  "period_start",
  "period_end",
  "metric",
  "value",
  "value_format",
] as const;

/** Columns that may be added to the CSV to describe a new metric without code changes. */
export const OPTIONAL_COLUMNS = [
  "dataset_label",
  "notes",
  "metric_label",
  "aggregation",
  "higher_is_better",
] as const;

const VALUE_FORMATS: ReadonlySet<string> = new Set(["integer", "currency_usd", "rate", "number"]);
const METRIC_KEY = /^[a-z][a-z0-9_]*$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
// Plain decimal number only: no currency symbols, thousands separators or exponents.
const NUMERIC = /^-?\d+(\.\d+)?$/;

function isValidIsoDate(s: string): boolean {
  if (!ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function clean(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().slice(0, MAX_FIELD_LENGTH) : "";
}

function parseBool(raw: string): boolean | undefined {
  const s = raw.toLowerCase();
  if (["true", "yes", "1", "higher"].includes(s)) return true;
  if (["false", "no", "0", "lower"].includes(s)) return false;
  return undefined;
}

/**
 * Parse and validate the long-format A/B test CSV.
 *
 * - Lines beginning with `#` are comments (the sample file starts with one).
 * - Invalid rows are skipped and reported as errors; suspicious-but-usable
 *   rows are kept and reported as warnings. Nothing is silently dropped.
 */
export function parseAbCsv(text: string): ParseResult {
  const errors: ParseIssue[] = [];
  const warnings: ParseIssue[] = [];
  const rows: DataRow[] = [];

  if (text.length > MAX_FILE_BYTES) {
    return { rows, errors: [{ line: 0, message: `File is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.` }], warnings };
  }

  // Strip a UTF-8 BOM, then blank out comment lines so line numbers stay accurate.
  const normalised = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .map((l) => (l.trimStart().startsWith("#") ? "" : l))
    .join("\n");

  const parsed = Papa.parse<string[]>(normalised, { header: false, skipEmptyLines: false });

  // Locate the header row (first non-empty line).
  const headerIdx = parsed.data.findIndex((r) => r.some((c) => c.trim() !== ""));
  if (headerIdx === -1) {
    return { rows, errors: [{ line: 0, message: "File is empty." }], warnings };
  }
  const header = parsed.data[headerIdx].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);

  const missing = REQUIRED_COLUMNS.filter((c) => col(c) === -1);
  if (missing.length) {
    return {
      rows,
      errors: [{ line: headerIdx + 1, message: `Missing required column(s): ${missing.join(", ")}.` }],
      warnings,
    };
  }

  const seen = new Map<string, number>();
  const testMeta = new Map<string, { name: string; start: string; end: string; line: number }>();
  let dataRowCount = 0;

  for (let i = headerIdx + 1; i < parsed.data.length; i++) {
    const raw = parsed.data[i];
    const line = i + 1;
    if (!raw || raw.every((c) => c.trim() === "")) continue;

    if (++dataRowCount > MAX_ROWS) {
      errors.push({ line, message: `Row limit of ${MAX_ROWS.toLocaleString()} exceeded; remaining rows ignored.` });
      break;
    }

    const get = (name: string) => (col(name) === -1 ? "" : clean(raw[col(name)]));

    const testId = get("test_id");
    const variant = get("variant");
    const market = get("market_group").toUpperCase();
    const metric = get("metric").toLowerCase();
    const valueRaw = get("value");
    const periodStart = get("period_start");
    const periodEnd = get("period_end");
    let format = get("value_format").toLowerCase();

    const rowErrors: string[] = [];
    if (!testId) rowErrors.push("test_id is empty");
    if (!variant) rowErrors.push("variant is empty");
    if (!market) rowErrors.push("market_group is empty");
    if (!METRIC_KEY.test(metric)) rowErrors.push(`metric "${metric}" must be snake_case (a-z, 0-9, _)`);
    if (!NUMERIC.test(valueRaw)) rowErrors.push(`value "${valueRaw}" is not a plain number`);
    if (!isValidIsoDate(periodStart)) rowErrors.push(`period_start "${periodStart}" is not a valid YYYY-MM-DD date`);
    if (!isValidIsoDate(periodEnd)) rowErrors.push(`period_end "${periodEnd}" is not a valid YYYY-MM-DD date`);
    if (rowErrors.length) {
      errors.push({ line, message: rowErrors.join("; ") });
      continue;
    }

    if (periodStart > periodEnd) warnings.push({ line, message: "period_start is after period_end" });

    if (!VALUE_FORMATS.has(format)) {
      warnings.push({ line, message: `Unknown value_format "${format}" — shown as a plain number` });
      format = "number";
    }

    const value = Number(valueRaw);
    if (format === "rate" && (value < 0 || value > 1)) {
      warnings.push({ line, message: `Rate ${value} for "${metric}" is outside 0–1 (rates should be fractions, e.g. 0.04 = 4%)` });
    }
    if ((format === "integer" || format === "currency_usd") && value < 0) {
      warnings.push({ line, message: `Negative value ${value} for "${metric}"` });
    }
    if (format === "integer" && !Number.isInteger(value)) {
      warnings.push({ line, message: `"${metric}" is marked integer but has a decimal value ${value}` });
    }

    const key = [testId, variant, market, metric].join("\u0000");
    if (seen.has(key)) {
      errors.push({
        line,
        message: `Duplicate of line ${seen.get(key)} (${testId} / ${variant} / ${market} / ${metric}) — ignored`,
      });
      continue;
    }
    seen.set(key, line);

    const testName = get("test_name") || testId;
    const meta = testMeta.get(testId);
    if (!meta) {
      testMeta.set(testId, { name: testName, start: periodStart, end: periodEnd, line });
    } else if (meta.name !== testName || meta.start !== periodStart || meta.end !== periodEnd) {
      warnings.push({ line, message: `Test ${testId} has a different name or period than line ${meta.line}` });
    }

    const higherRaw = get("higher_is_better");
    rows.push({
      datasetLabel: get("dataset_label"),
      testId,
      testName,
      variant,
      market,
      periodStart,
      periodEnd,
      metric,
      value,
      valueFormat: format as ValueFormat,
      notes: get("notes"),
      metricLabel: get("metric_label") || undefined,
      aggregation: get("aggregation") || undefined,
      higherIsBetter: higherRaw ? parseBool(higherRaw) : undefined,
    });
  }

  if (parsed.errors.length) {
    for (const e of parsed.errors.slice(0, 20)) {
      warnings.push({ line: (e.row ?? 0) + 1, message: `CSV syntax: ${e.message}` });
    }
  }

  if (!rows.length && !errors.length) errors.push({ line: 0, message: "No data rows found." });
  return { rows, errors, warnings };
}
