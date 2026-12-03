import type { ReactNode } from "react";
import { formatLift } from "@/lib/format";

export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

/** A bordered panel. No shadow: borders group content, they don't decorate it. */
export function Panel({ children, className, labelledBy }: { children: ReactNode; className?: string; labelledBy?: string }) {
  return (
    <section aria-labelledby={labelledBy} className={cx("rounded-xl border border-line bg-surface", className)}>
      {children}
    </section>
  );
}

export function PanelHeader({ id, title, subtitle, actions, info }: { id?: string; title: string; subtitle?: ReactNode; actions?: ReactNode; info?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 px-5 pb-4 pt-5">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <h2 id={id} className="text-lg font-semibold text-ink">{title}</h2>
          {info}
        </div>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}

type Tone = "neutral" | "good" | "bad" | "warn";

const TONES: Record<Tone, string> = {
  neutral: "bg-neutral-soft text-muted",
  good: "bg-good-soft text-good",
  bad: "bg-bad-soft text-bad",
  warn: "bg-warn-soft text-warn",
};

export function Badge({ tone = "neutral", children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", TONES[tone])}>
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
      {arrow && <span aria-hidden="true" className="text-[0.6rem]">{arrow}</span>}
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
  options: Array<{ value: T; label: string; disabled?: boolean }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg border border-line bg-surface p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cx(
            "rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:text-line-strong disabled:hover:bg-transparent",
            value === o.value ? "bg-ink text-white" : "text-muted hover:bg-canvas hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function FieldLabel({ htmlFor, id, children }: { htmlFor?: string; id?: string; children: ReactNode }) {
  return (
    <label id={id} htmlFor={htmlFor} className="mb-1.5 block text-xs font-medium text-muted">
      {children}
    </label>
  );
}

/** Input styling without a width, for inputs that size to their content. */
export const inputBaseClass = "rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink focus:border-ink";
export const inputClass = `w-full ${inputBaseClass}`;
