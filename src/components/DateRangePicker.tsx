"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  addDays,
  addMonths,
  clampDate,
  formatRangeShort,
  MIN_DAYS,
  monthGrid,
  monthLabel,
  monthStart,
  rangeDays,
  RANGE_PRESETS,
  type DateRange,
  type FixedPreset,
  type RangePreset,
} from "@/lib/date-range";
import { Select } from "./Select";
import { cx } from "./ui";

type MenuPreset = Exclude<RangePreset, "custom">;

interface Props {
  /** id of the visible "Dates" label. */
  labelId: string;
  preset: RangePreset;
  /** The "Last N days" presets this test's data supports; the others show greyed out. */
  presets: FixedPreset[];
  /** False when the test has one reporting period, which can't be split into shorter ranges. */
  splittable: boolean;
  /** The dates a range really covers once snapped to whole periods (null: no whole period fits). */
  coveredFor: (r: DateRange) => DateRange | null;
  /** First and last date in the test's data; days outside can't be picked. */
  bounds: DateRange;
  /** The range currently applied (used to seed the calendar and label the button). */
  applied: DateRange;
  onPreset: (p: MenuPreset) => void;
  onCustom: (r: DateRange) => void;
}

const popover = "absolute left-0 top-full z-30 mt-2 rounded-xl border border-line bg-surface shadow-[0_12px_32px_rgba(20,48,42,0.14)]";

/**
 * Date filter: one dropdown (All dates, Last 7/14/21/30 days, Custom range…).
 * "Custom range…" opens a two-month calendar with Cancel / Apply.
 * Ranges only include whole reporting periods, and must cover at least 7 days.
 */
export function DateRangePicker({ labelId, preset, presets, splittable, coveredFor, bounds, applied, onPreset, onCustom }: Props) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  // Open the calendar toward the side with room, so it never runs off the screen.
  const [alignRight, setAlignRight] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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
    rootRef.current?.querySelector("button")?.focus(); // back to the Dates dropdown
  }

  function openCalendar() {
    const box = rootRef.current?.getBoundingClientRect();
    // 39rem calendar + a 1rem margin must fit to the right of the picker's left edge.
    setAlignRight(!!box && box.left + 40 * 16 > window.innerWidth);
    setCalendarOpen(true);
  }

  const hint = (r: DateRange) => {
    const c = coveredFor(r);
    return c ? formatRangeShort(c) : undefined;
  };
  const options: Array<{ value: RangePreset; label: string; hint?: string; disabled?: boolean }> = [
    { value: "all", label: "All dates", hint: formatRangeShort(bounds) },
    ...RANGE_PRESETS.map((p) => {
      const ok = presets.includes(p.value);
      return { value: p.value, label: p.label, hint: ok ? hint({ from: addDays(bounds.to, -(p.days - 1)), to: bounds.to }) : undefined, disabled: !ok };
    }),
    // Last option: opens the calendar.
    { value: "custom", label: "Custom range…", hint: preset === "custom" ? formatRangeShort(applied) : undefined, disabled: !splittable },
  ];
  const days = rangeDays(bounds);
  const footer = !splittable
    ? `This test's data is one ${days}-day period (${formatRangeShort(bounds)}), so it can't be split into shorter ranges. Upload daily or weekly rows to use them.`
    : presets.length < RANGE_PRESETS.length
      ? "Greyed-out ranges are as long as the data, or no whole reporting period fits in them. Ranges count back from the last date in the data."
      : "Ranges count back from the last date in the data and include whole reporting periods only.";

  return (
    <div ref={rootRef} className="relative flex flex-wrap items-center gap-2 @[68rem]:flex-nowrap">
      <Select<RangePreset>
        labelId={labelId}
        value={preset}
        onChange={(v) => (v === "custom" ? openCalendar() : onPreset(v))}
        icon={<CalendarIcon />}
        display={preset === "custom" ? formatRangeShort(applied) : undefined}
        className="min-w-[11.5rem]"
        menuClassName="min-w-[18rem]"
        options={options}
        footer={footer}
      />

      {calendarOpen && (
        <CalendarDialog
          alignRight={alignRight}
          bounds={bounds}
          coveredFor={coveredFor}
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
  alignRight,
  bounds,
  coveredFor,
  initial,
  onCancel,
  onApply,
}: {
  alignRight: boolean;
  bounds: DateRange;
  coveredFor: (r: DateRange) => DateRange | null;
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
  // What the chosen dates really include once snapped to whole periods, and whether that's long enough.
  const covered = start && end ? coveredFor({ from: start, to: end }) : null;
  const problem = !start || !end ? null : !covered ? "No whole reporting period fits in these dates." : rangeDays(covered) < MIN_DAYS ? `Choose at least ${MIN_DAYS} days.` : null;
  const summary = !start
    ? "Choose a start date"
    : !end
      ? `${formatRangeShort({ from: start, to: start })} – choose an end date`
      : covered && (covered.from !== start || covered.to !== end)
        ? `${formatRangeShort(covered)} (whole periods only)`
        : formatRangeShort({ from: start, to: end });

  const navButton = "grid h-9 w-9 place-items-center rounded-lg border border-line-strong text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Choose a custom date range"
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
      className={cx(popover, "w-[min(calc(100vw-2rem),20.5rem)] sm:w-[39rem]", alignRight && "left-auto right-0")}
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
          <span className={cx("block text-xs", problem && "font-medium text-bad")}>
            {problem ?? `Data available ${formatRangeShort(bounds)}. At least ${MIN_DAYS} days.`}
          </span>
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="rounded-md px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas">
            Cancel
          </button>
          <button
            type="button"
            disabled={!start || !end || !!problem}
            onClick={() => start && end && !problem && onApply({ from: start, to: end })}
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
