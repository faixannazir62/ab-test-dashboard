"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  addDays,
  addMonths,
  clampDate,
  formatRangeShort,
  monthGrid,
  monthLabel,
  monthStart,
  RANGE_PRESETS,
  type DateRange,
  type FixedPreset,
  type RangePreset,
} from "@/lib/date-range";
import { Select } from "./Select";
import { cx } from "./ui";

interface Props {
  /** id of the visible "Dates" label. */
  labelId: string;
  preset: RangePreset;
  /** The dates each fixed preset covers (shown beside each option). */
  presetRanges: Record<FixedPreset, DateRange>;
  /** Presets with no complete reporting period: shown greyed out. */
  unavailable: Set<RangePreset>;
  /** First and last date in the test's data; days outside can't be picked. */
  bounds: DateRange;
  /** The range currently applied (used to seed the calendar). */
  applied: DateRange;
  onPreset: (p: FixedPreset) => void;
  onCustom: (r: DateRange) => void;
}

const popover = "absolute left-0 top-full z-30 mt-2 rounded-xl border border-line bg-surface shadow-[0_12px_32px_rgba(20,48,42,0.14)]";

/**
 * Date filter: a preset dropdown, plus a separate "Custom range" button to its
 * right that opens a two-month calendar with Cancel / Apply.
 */
export function DateRangePicker({ labelId, preset, presetRanges, unavailable, bounds, applied, onPreset, onCustom }: Props) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const customButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!calendarOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setCalendarOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [calendarOpen]);

  function closeCalendar() {
    setCalendarOpen(false);
    customButtonRef.current?.focus();
  }

  return (
    <div ref={rootRef} className="relative flex flex-wrap items-center gap-2 @[68rem]:flex-nowrap">
      <Select<FixedPreset>
        labelId={labelId}
        value={preset === "custom" ? null : preset}
        onChange={onPreset}
        icon={<CalendarIcon />}
        display={preset === "custom" ? <span className="text-muted">Preset ranges</span> : undefined}
        className="min-w-[11.5rem]"
        menuClassName="@[68rem]:left-auto @[68rem]:right-0"
        options={RANGE_PRESETS.map((p) => ({
          value: p.value,
          label: p.label,
          hint: formatRangeShort(presetRanges[p.value]),
          disabled: unavailable.has(p.value),
        }))}
        footer={unavailable.size > 0 ? "Greyed-out ranges are shorter than this test's reporting periods, so they have no complete data." : undefined}
      />

      <button
        ref={customButtonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={calendarOpen}
        onClick={() => setCalendarOpen((o) => !o)}
        className={cx(
          "inline-flex items-center gap-2 whitespace-nowrap rounded-lg border bg-surface px-3 py-2 text-sm font-medium text-ink transition-colors hover:bg-canvas",
          preset === "custom" || calendarOpen ? "border-ink" : "border-line-strong",
        )}
      >
        <CalendarIcon />
        {preset === "custom" ? formatRangeShort(applied) : "Custom range"}
      </button>

      {calendarOpen && (
        <CalendarDialog
          bounds={bounds}
          // A preset can reach past the data (e.g. 30 days before a 21-day test); start inside it.
          initial={{ from: clampDate(applied.from, bounds), to: clampDate(applied.to, bounds) }}
          onCancel={closeCalendar}
          onApply={(r) => {
            onCustom(r);
            closeCalendar();
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Calendar dialog                                                     */
/* ------------------------------------------------------------------ */

function CalendarDialog({
  bounds,
  initial,
  onCancel,
  onApply,
}: {
  bounds: DateRange;
  initial: DateRange;
  onCancel: () => void;
  onApply: (r: DateRange) => void;
}) {
  const [start, setStart] = useState<string | null>(initial.from);
  const [end, setEnd] = useState<string | null>(initial.to);
  const [hover, setHover] = useState<string | null>(null);
  // The right-hand month holds the end of the current range; the left shows the month before.
  const [rightMonth, setRightMonth] = useState(() => monthStart(initial.to));
  const [focused, setFocused] = useState(initial.to);
  const gridRef = useRef<HTMLDivElement>(null);
  const leftMonth = addMonths(rightMonth, -1);

  const canPrev = leftMonth > monthStart(bounds.from) || (window.matchMedia?.("(max-width: 639px)").matches && rightMonth > monthStart(bounds.from));
  const canNext = rightMonth < monthStart(bounds.to);

  // Move keyboard focus to the focused day after it changes.
  useEffect(() => {
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus();
  }, [focused, rightMonth]);

  function pick(d: string) {
    setFocused(d);
    if (!start || end) {
      setStart(d);
      setEnd(null);
    } else if (d < start) {
      setStart(d);
    } else {
      setEnd(d);
    }
  }

  function focusDay(d: string) {
    const next = d < bounds.from ? bounds.from : d > bounds.to ? bounds.to : d;
    setFocused(next);
    const m = monthStart(next);
    if (m > rightMonth) setRightMonth(m);
    else if (m < leftMonth) setRightMonth(addMonths(m, 1));
  }

  function onDayKey(e: ReactKeyboardEvent, d: string) {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in moves) {
      e.preventDefault();
      focusDay(addDays(d, moves[e.key]));
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      focusDay(addDays(d, e.key === "PageUp" ? -30 : 30));
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  }

  const previewEnd = end ?? (start && hover && hover >= start ? hover : null);
  const inRange = (d: string) => !!start && !!previewEnd && d > start && d < previewEnd;
  const summary = !start ? "Choose a start date" : !end ? `${formatRangeShort({ from: start, to: start })} – choose an end date` : formatRangeShort({ from: start, to: end });

  const navButton = "grid h-9 w-9 place-items-center rounded-lg border border-line-strong text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Choose a custom date range"
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
      className={cx(popover, "w-[min(calc(100vw-2rem),20.5rem)] sm:w-[39rem] @[68rem]:left-auto @[68rem]:right-0")}
    >
      <div ref={gridRef} className="relative px-4 pb-4 pt-4 sm:px-5">
        <button type="button" aria-label="Previous month" disabled={!canPrev} onClick={() => setRightMonth(addMonths(rightMonth, -1))} className={cx(navButton, "absolute left-4 top-4 sm:left-5")}>
          <Chevron direction="left" />
        </button>
        <button type="button" aria-label="Next month" disabled={!canNext} onClick={() => setRightMonth(addMonths(rightMonth, 1))} className={cx(navButton, "absolute right-4 top-4 sm:right-5")}>
          <Chevron direction="right" />
        </button>

        <div className="grid gap-8 sm:grid-cols-2">
          {[leftMonth, rightMonth].map((month, i) => (
            <div key={month} className={cx(i === 0 && "hidden sm:block")}>
              <h3 className="flex h-9 items-center justify-center text-base font-semibold text-ink" aria-live="polite">{monthLabel(month)}</h3>
              <table role="grid" aria-label={monthLabel(month)} className="mt-3 w-full border-collapse text-center text-sm">
                <thead>
                  <tr>
                    {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                      <th key={d} scope="col" className="pb-2 text-xs font-medium text-muted">{d}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {monthGrid(month).map((week) => (
                    <tr key={week[0]}>
                      {week.map((d) => {
                        const outside = d.slice(0, 7) !== month.slice(0, 7);
                        if (outside) {
                          return (
                            <td key={d} className="p-0.5">
                              <span aria-hidden="true" className="grid h-9 w-full place-items-center text-line-strong">{Number(d.slice(8))}</span>
                            </td>
                          );
                        }
                        const disabled = d < bounds.from || d > bounds.to;
                        const isEdge = d === start || d === previewEnd;
                        return (
                          <td key={d} className="p-0.5">
                            <button
                              type="button"
                              data-date={d}
                              tabIndex={d === focused ? 0 : -1}
                              disabled={disabled}
                              aria-pressed={isEdge}
                              aria-label={new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}
                              onClick={() => pick(d)}
                              onMouseEnter={() => setHover(d)}
                              onKeyDown={(e) => onDayKey(e, d)}
                              className={cx(
                                "grid h-9 w-full place-items-center rounded-md tabular-nums transition-colors",
                                disabled && "cursor-not-allowed text-line-strong",
                                !disabled && !isEdge && !inRange(d) && "text-ink hover:bg-canvas",
                                inRange(d) && "bg-neutral-soft text-ink",
                                isEdge && "bg-ink font-semibold text-white",
                              )}
                            >
                              {Number(d.slice(8))}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 sm:px-5">
        <p className="text-sm text-muted" aria-live="polite">
          {summary}
          <span className="block text-xs">Data available {formatRangeShort(bounds)}</span>
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="rounded-md px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas">
            Cancel
          </button>
          <button
            type="button"
            disabled={!start || !end}
            onClick={() => start && end && onApply({ from: start, to: end })}
            className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

function CalendarIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
      <path d="M3 8.5h14M7 2.75v3.5M13 2.75v3.5" />
    </svg>
  );
}

function Chevron({ direction }: { direction: "left" | "right" }) {
  const rotate = direction === "left" ? "rotate-90" : "-rotate-90";
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className={cx("h-4 w-4 shrink-0 text-muted transition-transform", rotate)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5.5 8l4.5 4.5L14.5 8" />
    </svg>
  );
}
