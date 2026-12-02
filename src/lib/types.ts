/**
 * Core domain types for the A/B testing dashboard.
 *
 * The CSV is "long" format: one row per (test, variant, market, metric).
 * That shape is what makes the dashboard scalable — a new metric is just
 * more rows, so nothing in the UI is hard-coded to a fixed column list.
 */

export type ValueFormat = "integer" | "currency_usd" | "rate" | "number";

/** One validated row from the CSV. */
export interface DataRow {
  datasetLabel: string;
  testId: string;
  testName: string;
  variant: string;
  market: string;
  periodStart: string; // ISO date (YYYY-MM-DD)
  periodEnd: string; // ISO date (YYYY-MM-DD)
  metric: string; // snake_case metric key
  value: number;
  valueFormat: ValueFormat;
  notes: string;
  /** Optional per-row overrides (extra CSV columns) — see metrics.ts. */
  metricLabel?: string;
  aggregation?: string;
  higherIsBetter?: boolean;
}

/** How a metric is combined when several markets are selected. */
export type Aggregation =
  | { kind: "sum" }
  | { kind: "ratio"; numerator: string; denominator: string }
  | { kind: "weighted_mean"; weight: string };

export type MetricGroup = "Funnel" | "Revenue" | "Retention & upsell" | "Supporting" | "Additional";

export interface MetricDefinition {
  key: string;
  label: string;
  format: ValueFormat;
  group: MetricGroup;
  aggregation: Aggregation;
  higherIsBetter: boolean;
  description?: string;
  /** Listed as required by the assessment brief. */
  required: boolean;
  /** Auto-discovered from the data (not in the built-in registry). */
  discovered: boolean;
}

export interface ParseIssue {
  line: number; // 1-based line number in the source file (0 = file-level)
  message: string;
}

export interface ParseResult {
  rows: DataRow[];
  errors: ParseIssue[];
  warnings: ParseIssue[];
}

/** A computed metric value for one variant (after market filtering/aggregation). */
export interface CellValue {
  value: number | null;
  /** Human-readable explanation of how the number was produced. */
  method: string;
}
