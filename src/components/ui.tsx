import type { ReactNode } from "react";
import { formatLift } from "@/lib/format";

export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("rounded-xl border border-line bg-surface shadow-sm", className)}>{children}</section>;
}

export function CardHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
      <div>
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}

type Tone = "neutral" | "good" | "bad" | "info" | "warn";

const TONES: Record<Tone, string> = {
  neutral: "bg-neutral-soft text-muted",
  good: "bg-good-soft text-good",
  bad: "bg-bad-soft text-bad",
  info: "bg-accent-soft text-accent",
  warn: "bg-warn-soft text-warn",
};

export function Badge({ tone = "neutral", children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums", TONES[tone])}>
      {children}
    </span>
  );
}

/** Lift vs baseline, coloured by whether the change is good for this metric. */
export function LiftBadge({ lift, higherIsBetter, neutral, title }: { lift: number | null; higherIsBetter: boolean; neutral?: boolean; title?: string }) {
  if (lift === null) return <Badge title={title}>—</Badge>;
  const flat = Math.abs(lift) < 0.00005;
  const good = higherIsBetter ? lift > 0 : lift < 0;
  const tone: Tone = neutral || flat ? "neutral" : good ? "good" : "bad";
  const arrow = flat ? "" : lift > 0 ? "▲" : "▼";
  return (
    <Badge tone={tone} title={title}>
      {arrow && <span aria-hidden="true" className="text-[8px]">{arrow}</span>}
      {formatLift(lift)}
    </Badge>
  );
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-lg border border-line bg-canvas p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent",
            value === o.value ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function FieldLabel({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted">
      {children}
    </label>
  );
}

export const selectClass =
  "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink shadow-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20";
