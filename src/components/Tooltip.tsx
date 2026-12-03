"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "./ui";

/**
 * An explanation that opens on hover, keyboard focus or tap.
 *
 * Without children it renders a small "i" button; with children, they become
 * the trigger (e.g. a value with a dotted underline). The tip is drawn in a
 * portal with fixed positioning, so scrolling tables and panels never clip it.
 */
export function Tooltip({ content, label, children, className }: { content: ReactNode; label: string; children?: ReactNode; className?: string }) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Place below the trigger, inside the viewport; flip above when there's no room.
  useLayoutEffect(() => {
    if (!open) return setPos(null);
    const t = triggerRef.current?.getBoundingClientRect();
    const tip = tipRef.current?.getBoundingClientRect();
    if (!t || !tip) return;
    const margin = 12;
    const left = Math.min(Math.max(t.left + t.width / 2 - tip.width / 2, margin), window.innerWidth - tip.width - margin);
    const below = t.bottom + 8;
    const top = below + tip.height > window.innerHeight - margin && t.top - 8 - tip.height > margin ? t.top - 8 - tip.height : below;
    setPos({ left, top });
  }, [open]);

  // Close on scroll, resize, Escape, or a tap elsewhere.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => {
      if (!triggerRef.current?.contains(e.target as Node)) close();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={children ? undefined : label}
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        className={cx(
          children
            ? "cursor-help rounded-sm text-left underline decoration-line-strong decoration-dotted underline-offset-4"
            : "inline-grid h-5 w-5 shrink-0 place-items-center rounded-full text-muted hover:text-ink",
          className,
        )}
      >
        {children ?? (
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <circle cx="10" cy="10" r="7.25" />
            <path d="M10 9v4.5" />
            <circle cx="10" cy="6.4" r="0.4" fill="currentColor" />
          </svg>
        )}
      </button>
      {open &&
        createPortal(
          <div
            ref={tipRef}
            id={id}
            role="tooltip"
            className="pointer-events-none fixed z-50 w-max max-w-[min(20rem,calc(100vw-1.5rem))] space-y-1.5 rounded-lg border border-line bg-surface px-3 py-2.5 text-left text-xs font-normal leading-relaxed text-ink shadow-[0_8px_24px_rgba(20,48,42,0.16)]"
            style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: "hidden" }}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}

/** A labelled line inside a tooltip: "Label: text". */
export function TipLine({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <p>
      {label && <span className="font-semibold">{label}: </span>}
      {children}
    </p>
  );
}
