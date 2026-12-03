"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { cx } from "./ui";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** Secondary text shown on the right, e.g. the dates a preset covers. */
  hint?: string;
  disabled?: boolean;
}

interface BaseProps<T extends string> {
  /** id of the visible label element that names this control. */
  labelId: string;
  options: Array<SelectOption<T>>;
  /** Icon shown before the value in the button. */
  icon?: ReactNode;
  /** Overrides the button text (defaults to the selected option's label). */
  display?: ReactNode;
  /** Note shown under the options, e.g. why some are disabled. */
  footer?: ReactNode;
  className?: string;
  menuClassName?: string;
}

type Props<T extends string> =
  | (BaseProps<T> & { multiple?: false; value: T | null; onChange: (v: T) => void })
  | (BaseProps<T> & { multiple: true; value: T[]; onChange: (v: T[]) => void });

/**
 * A white dropdown that replaces the native <select>, whose popup is drawn by
 * the operating system and can't follow the page's theme. Implements the
 * ARIA listbox pattern: arrow keys, Home/End, Enter/Space, Escape, Tab.
 */
export function Select<T extends string>(props: Props<T>) {
  const { labelId, options, icon, display, footer, className, menuClassName } = props;
  const id = useId();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Open toward the left when the menu would run past the right edge of the screen.
  const [alignRight, setAlignRight] = useState(false);

  const selected: T[] = props.multiple ? props.value : props.value === null ? [] : [props.value];
  const enabled = options.filter((o) => !o.disabled).map((o) => o.value);
  const [active, setActive] = useState<T | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    listRef.current?.focus();
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return setAlignRight(false);
    const trigger = rootRef.current?.getBoundingClientRect();
    const menu = menuRef.current?.getBoundingClientRect();
    if (trigger && menu) setAlignRight(trigger.left + menu.width > window.innerWidth - 16 && trigger.right - menu.width >= 16);
  }, [open]);

  function openMenu() {
    setActive(selected.find((v) => enabled.includes(v)) ?? enabled[0]);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  function choose(v: T) {
    if (props.multiple) {
      props.onChange(props.value.includes(v) ? props.value.filter((x) => x !== v) : [...props.value, v]);
    } else {
      props.onChange(v);
      close();
    }
  }

  function move(step: 1 | -1) {
    if (!enabled.length) return;
    const i = active ? enabled.indexOf(active) : -1;
    setActive(enabled[(i + step + enabled.length) % enabled.length]);
  }

  function onListKey(e: ReactKeyboardEvent) {
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      Home: () => setActive(enabled[0]),
      End: () => setActive(enabled.at(-1)),
      Enter: () => active && choose(active),
      " ": () => active && choose(active),
      Escape: close,
      Tab: () => setOpen(false),
    };
    if (keys[e.key]) {
      if (e.key !== "Tab") e.preventDefault();
      keys[e.key]();
    }
  }

  const current = options.find((o) => o.value === selected[0]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        id={`${id}-button`}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${labelId} ${id}-button`}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            openMenu();
          }
        }}
        className={cx(
          "flex w-full items-center justify-between gap-2 rounded-lg border bg-surface px-3 py-2 text-left text-sm font-medium text-ink transition-colors hover:bg-canvas",
          open ? "border-ink" : "border-line-strong",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {icon}
          <span className="truncate">{display ?? current?.label ?? "Select…"}</span>
        </span>
        <svg aria-hidden="true" viewBox="0 0 20 20" className={cx("h-4 w-4 shrink-0 text-muted transition-transform", open && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5.5 8l4.5 4.5L14.5 8" />
        </svg>
      </button>

      {open && (
        <div
          ref={menuRef}
          className={cx(
            "absolute top-full z-30 mt-2 w-max min-w-full max-w-[min(calc(100vw-2rem),30rem)] rounded-xl border border-line bg-surface py-1.5 shadow-[0_12px_32px_rgba(20,48,42,0.14)]",
            alignRight ? "right-0" : "left-0",
            menuClassName,
          )}
        >
          <ul
            ref={listRef}
            role="listbox"
            tabIndex={-1}
            aria-labelledby={labelId}
            aria-multiselectable={props.multiple || undefined}
            aria-activedescendant={active ? `${id}-${active}` : undefined}
            onKeyDown={onListKey}
            className="max-h-80 overflow-y-auto outline-none"
          >
            {options.map((o) => {
              const isSelected = selected.includes(o.value);
              return (
                <li
                  key={o.value}
                  id={`${id}-${o.value}`}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={o.disabled || undefined}
                  onMouseEnter={() => !o.disabled && setActive(o.value)}
                  onClick={() => !o.disabled && choose(o.value)}
                  className={cx(
                    "mx-1.5 flex items-center justify-between gap-4 rounded-md px-3 py-2 text-sm",
                    o.disabled ? "cursor-not-allowed text-line-strong" : "cursor-pointer text-ink",
                    !o.disabled && active === o.value && "bg-neutral-soft",
                    isSelected && !props.multiple && "font-semibold",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    {props.multiple && (
                      <span
                        aria-hidden="true"
                        className={cx(
                          "grid h-4 w-4 shrink-0 place-items-center rounded border text-[0.65rem] leading-none",
                          isSelected ? "border-ink bg-ink text-white" : "border-line-strong bg-surface",
                          o.disabled && "opacity-50",
                        )}
                      >
                        {isSelected ? "✓" : ""}
                      </span>
                    )}
                    <span className="whitespace-nowrap">{o.label}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {o.hint && <span className={cx("text-xs font-normal", o.disabled ? "text-line-strong" : "text-muted")}>{o.hint}</span>}
                    {!props.multiple && <span aria-hidden="true" className="w-3 text-ink">{isSelected ? "✓" : ""}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          {footer && (
            // Zero width + min-w-full: the note wraps to the options' width instead of widening the menu.
            <div className="w-0 min-w-full px-1.5">
              <p className="mt-1.5 border-t border-line px-3 pb-1 pt-2.5 text-xs text-muted">{footer}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
