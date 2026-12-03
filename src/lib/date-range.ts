import { periodDays, type Segment, type TestSummary } from "./analysis";

/**
 * The date filter: presets and calendar maths.
 *
 * Presets count back from the LATEST date in the test's data (not the wall
 * clock), because test data is reported after the fact. The CSV holds totals
 * per reporting period (a day, a week, a month…), so a range only ever
 * includes whole periods that lie inside it: a period is never split. All
 * dates are ISO (YYYY-MM-DD) strings and every range is inclusive.
 */

export type RangePreset = "all" | "7d" | "14d" | "21d" | "30d" | "custom";
export type FixedPreset = Exclude<RangePreset, "custom" | "all">;

export interface DateRange {
  from: string;
  to: string;
}

/** The "Last N days" presets, in menu order. */
export const RANGE_PRESETS: Array<{ value: FixedPreset; label: string; days: number }> = [
  { value: "7d", label: "Last 7 days", days: 7 },
  { value: "14d", label: "Last 14 days", days: 14 },
  { value: "21d", label: "Last 21 days", days: 21 },
  { value: "30d", label: "Last 30 days", days: 30 },
];

/** A range must cover at least this many days of data. */
export const MIN_DAYS = 7;
/** Shorter ranges are allowed but flagged as an early read. */
export const SHORT_DAYS = 14;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: string | undefined): s is string {
  if (!s || !ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isRangePreset(s: string | undefined): s is RangePreset {
  return s === "all" || s === "custom" || RANGE_PRESETS.some((p) => p.value === s);
}

function toDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIso(d);
}

/** The inclusive range for a preset, ending on the latest date in the data. */
export function presetRange(preset: Exclude<RangePreset, "custom">, bounds: DateRange): DateRange {
  if (preset === "all") return bounds;
  const days = RANGE_PRESETS.find((p) => p.value === preset)!.days;
  return { from: addDays(bounds.to, -(days - 1)), to: bounds.to };
}

/** True when the test has more than one reporting period, so a date filter has something to filter. */
export function hasSeveralPeriods(test: TestSummary): boolean {
  return new Set(test.segments.map((s) => `${s.start}|${s.end}`)).size > 1;
}

/** Segments (any market) whose whole period lies inside the range. */
export function segmentsInRange(test: TestSummary, r: DateRange): Segment[] {
  return test.segments.filter((s) => s.start >= r.from && s.end <= r.to);
}

/** The dates the whole periods inside a range actually cover, or null if none fit. */
export function coveredRange(test: TestSummary, r: DateRange): DateRange | null {
  const segs = segmentsInRange(test, r);
  if (!segs.length) return null;
  return { from: segs.map((s) => s.start).sort()[0], to: segs.map((s) => s.end).sort().at(-1)! };
}

/** Days a range covers (inclusive). */
export function rangeDays(r: DateRange): number {
  return periodDays(r.from, r.to);
}

/**
 * The presets worth offering for a test: the data must be longer than the
 * preset, and the whole periods inside it must cover at least MIN_DAYS.
 */
export function availablePresets(test: TestSummary): FixedPreset[] {
  const bounds = { from: test.periodStart, to: test.periodEnd };
  const total = rangeDays(bounds);
  return RANGE_PRESETS.filter((p) => {
    if (p.days >= total) return false;
    const c = coveredRange(test, presetRange(p.value, bounds));
    return !!c && rangeDays(c) >= MIN_DAYS && rangeDays(c) < total;
  }).map((p) => p.value);
}

/** Keep a date inside the data's bounds. */
export function clampDate(iso: string, bounds: DateRange): string {
  return iso < bounds.from ? bounds.from : iso > bounds.to ? bounds.to : iso;
}

/* ------------------------------------------------------------------ */
/* Calendar                                                            */
/* ------------------------------------------------------------------ */

/** First day of the month containing `iso`, e.g. 2026-10-21 → 2026-10-01. */
export function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

/** First day of the month `n` months after (or before) the month of `iso`. */
export function addMonths(iso: string, n: number): string {
  const d = toDate(monthStart(iso));
  d.setUTCMonth(d.getUTCMonth() + n);
  return toIso(d);
}

export function monthLabel(iso: string): string {
  return toDate(iso).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * The weeks shown for a month, Sunday first. Leading and trailing days from
 * the neighbouring months fill out the first and last week only, so a month
 * takes 4–6 rows.
 */
export function monthGrid(iso: string): string[][] {
  const first = monthStart(iso);
  const lead = toDate(first).getUTCDay(); // 0 = Sunday
  const days = new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0)).getUTCDate();
  const weeks = Math.ceil((lead + days) / 7);
  const start = addDays(first, -lead);
  return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)));
}

/** "Oct 15 – 21, 2026", "Sep 22 – Oct 21, 2026" or "Oct 21, 2026". */
export function formatRangeShort(r: DateRange): string {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const parts = (iso: string) => ({ y: iso.slice(0, 4), m: MONTHS[Number(iso.slice(5, 7)) - 1], d: String(Number(iso.slice(8, 10))) });
  const a = parts(r.from);
  const b = parts(r.to);
  if (r.from === r.to) return `${b.m} ${b.d}, ${b.y}`;
  if (a.y !== b.y) return `${a.m} ${a.d}, ${a.y} – ${b.m} ${b.d}, ${b.y}`;
  if (a.m !== b.m) return `${a.m} ${a.d} – ${b.m} ${b.d}, ${b.y}`;
  return `${a.m} ${a.d} – ${b.d}, ${b.y}`;
}
