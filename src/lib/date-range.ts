/**
 * Date-range presets and calendar maths for the date filter.
 *
 * Presets count back from the LATEST date in the data (not the wall clock),
 * because test data is reported after the fact: "Today" is the last day the
 * data covers and "Last 7 days" is the 7 days ending there. All dates are
 * ISO (YYYY-MM-DD) strings and every range is inclusive.
 */

export type RangePreset = "today" | "yesterday" | "7d" | "14d" | "30d" | "custom";
export type FixedPreset = Exclude<RangePreset, "custom">;

export interface DateRange {
  from: string;
  to: string;
}

/** The fixed presets, in menu order. "Custom range" is a separate control. */
export const RANGE_PRESETS: Array<{ value: FixedPreset; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 days" },
  { value: "14d", label: "Last 14 days" },
  { value: "30d", label: "Last 30 days" },
];

export const DEFAULT_PRESET: FixedPreset = "30d";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: string | undefined): s is string {
  if (!s || !ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isRangePreset(s: string | undefined): s is RangePreset {
  return s === "custom" || RANGE_PRESETS.some((p) => p.value === s);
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
export function presetRange(preset: FixedPreset, bounds: DateRange): DateRange {
  const last = bounds.to;
  switch (preset) {
    case "today":
      return { from: last, to: last };
    case "yesterday": {
      const d = addDays(last, -1);
      return { from: d, to: d };
    }
    case "7d":
      return { from: addDays(last, -6), to: last };
    case "14d":
      return { from: addDays(last, -13), to: last };
    case "30d":
      return { from: addDays(last, -29), to: last };
  }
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
