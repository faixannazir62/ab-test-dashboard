"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "./ui";

const NAV = [
  { group: "Analytics", href: "/", label: "Dashboard", icon: <GridIcon /> },
  { group: "Data", href: "/data", label: "Upload CSV", icon: <UploadIcon /> },
] as const;

const DESKTOP = "(min-width: 1024px)";

/**
 * Page frame: a left drawer with the navigation, and a top bar.
 * On wide screens the drawer sits beside the page and can be closed to give
 * the results more room; on small screens it slides over the page.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false); // wide screens
  const [mobileOpen, setMobileOpen] = useState(false); // small screens
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const current = NAV.find((n) => n.href === pathname) ?? NAV[0];

  // Escape closes the drawer when it covers the page.
  useEffect(() => {
    if (!mobileOpen) return;
    closeButtonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMobileOpen(false);
      openButtonRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  function openDrawer() {
    if (window.matchMedia(DESKTOP).matches) setCollapsed(false);
    else setMobileOpen(true);
  }

  function closeDrawer() {
    if (window.matchMedia(DESKTOP).matches) setCollapsed(true);
    else setMobileOpen(false);
    // Return focus to the button that opens it again.
    requestAnimationFrame(() => openButtonRef.current?.focus());
  }

  const squareButton = "grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line-strong bg-surface text-ink transition-colors hover:bg-canvas";

  return (
    <div className="flex min-h-screen">
      {/* Backdrop for the sliding drawer on small screens. */}
      {mobileOpen && <div aria-hidden="true" onClick={closeDrawer} className="fixed inset-0 z-30 bg-ink/30 lg:hidden" />}

      <aside
        id="app-drawer"
        aria-label="Main menu"
        className={cx(
          "fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-line bg-surface transition-transform duration-200",
          mobileOpen ? "visible translate-x-0" : "invisible -translate-x-full",
          "lg:visible lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          collapsed && "lg:hidden",
        )}
      >
        <div className="px-5 pt-6">
          <button ref={closeButtonRef} type="button" aria-label="Close menu" aria-controls="app-drawer" onClick={closeDrawer} className={squareButton}>
            <Chevron direction="left" />
          </button>
        </div>

        <nav aria-label="Pages" className="mt-8 flex-1 space-y-7 overflow-y-auto px-4 pb-6">
          {NAV.map((item) => {
            const active = item.href === current.href;
            return (
              <div key={item.href}>
                <p className="px-3 text-xs font-medium text-muted">{item.group}</p>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={cx(
                    "mt-2 flex items-center gap-3 rounded-lg border-l-[3px] px-3 py-2.5 text-sm transition-colors",
                    active ? "border-good bg-good-soft font-semibold text-good" : "border-transparent font-medium text-ink hover:bg-canvas",
                  )}
                >
                  {item.icon}
                  {item.label}
                </Link>
              </div>
            );
          })}
        </nav>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
            <button
              ref={openButtonRef}
              type="button"
              aria-label="Open menu"
              aria-controls="app-drawer"
              aria-expanded={mobileOpen}
              onClick={openDrawer}
              className={cx(squareButton, !collapsed && "lg:hidden")}
            >
              <MenuIcon />
            </button>
            <nav aria-label="Breadcrumb" className="min-w-0">
              <ol className="flex min-w-0 items-center gap-2.5 text-sm">
                <li className="flex shrink-0 items-center gap-2.5">
                  <Logo />
                  <Link href="/" className="font-semibold text-ink hover:underline hover:underline-offset-4">
                    A/B test results
                  </Link>
                </li>
                <li aria-hidden="true" className="text-line-strong">/</li>
                <li className="min-w-0">
                  <h1 aria-current="page" className="truncate font-medium text-muted">{current.label}</h1>
                </li>
              </ol>
            </nav>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

/** Two bars side by side: a control and a variant being compared. */
function Logo() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="h-8 w-8 shrink-0">
      <rect width="32" height="32" rx="8" className="fill-ink" />
      <rect x="9" y="13" width="5.5" height="11" rx="1.5" fill="#ffffff" fillOpacity="0.55" />
      <rect x="17.5" y="8" width="5.5" height="16" rx="1.5" fill="#ffffff" />
    </svg>
  );
}

const iconProps = {
  "aria-hidden": true,
  viewBox: "0 0 20 20",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg {...iconProps} strokeWidth={1.8} className="h-4 w-4">
      <path d={direction === "left" ? "M12.5 5l-5 5 5 5" : "M7.5 5l5 5-5 5"} />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg {...iconProps} strokeWidth={1.8} className="h-4 w-4">
      <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg {...iconProps} className="h-5 w-5 shrink-0">
      <rect x="3" y="3" width="5.5" height="5.5" rx="1.2" />
      <rect x="11.5" y="3" width="5.5" height="5.5" rx="1.2" />
      <rect x="3" y="11.5" width="5.5" height="5.5" rx="1.2" />
      <rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1.2" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg {...iconProps} className="h-5 w-5 shrink-0">
      <path d="M10 13V3.5M6.25 7.25L10 3.5l3.75 3.75" />
      <path d="M3.5 12.5v2.75c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25V12.5" />
    </svg>
  );
}
