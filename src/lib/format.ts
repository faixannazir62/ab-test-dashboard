import type { ValueFormat } from "./types";

const integerFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const currencyFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percentFmt = new Intl.NumberFormat("en-US", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numberFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

export function formatValue(value: number | null, format: ValueFormat): string {
  if (value === null || !Number.isFinite(value)) return "—";
  switch (format) {
    case "integer":
      return integerFmt.format(value);
    case "currency_usd":
      return currencyFmt.format(value);
    case "rate":
      return percentFmt.format(value);
    default:
      return numberFmt.format(value);
  }
}

/** Absolute difference, in the metric's own unit (percentage points for rates). */
export function formatDelta(delta: number | null, format: ValueFormat): string {
  if (delta === null || !Number.isFinite(delta)) return "—";
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "±";
  const abs = Math.abs(delta);
  switch (format) {
    case "rate":
      return `${sign}${(abs * 100).toFixed(2)} pp`;
    case "currency_usd":
      return `${sign}${currencyFmt.format(abs)}`;
    case "integer":
      return `${sign}${integerFmt.format(abs)}`;
    default:
      return `${sign}${numberFmt.format(abs)}`;
  }
}

export function formatLift(lift: number | null): string {
  if (lift === null || !Number.isFinite(lift)) return "—";
  const pct = lift * 100;
  if (Math.abs(pct) < 0.005) return "0.00%";
  return `${pct > 0 ? "+" : "−"}${Math.abs(pct).toFixed(2)}%`;
}

export function formatPValue(p: number): string {
  return p < 0.001 ? "< 0.001" : p.toFixed(3);
}

/** "p = 0.013", or "p < 0.001" for very small values (never "p = < 0.001"). */
export function formatP(p: number): string {
  return p < 0.001 ? "p < 0.001" : `p = ${p.toFixed(3)}`;
}

export function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
