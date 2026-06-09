"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type ProjectSortMode = "activity" | "edited" | "created";

const MODES: { id: ProjectSortMode; menuLabel: string; triggerLabel: string }[] = [
  { id: "activity", menuLabel: "Recent activity", triggerLabel: "Activity" },
  { id: "edited", menuLabel: "Last edited", triggerLabel: "Last edited" },
  { id: "created", menuLabel: "Date created", triggerLabel: "Date created" },
];

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

export function ProjectSortDropdown({
  value,
  onChange,
}: {
  value: ProjectSortMode;
  onChange: (mode: ProjectSortMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const triggerLabel = MODES.find((m) => m.id === value)?.triggerLabel ?? "Activity";

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = useCallback(
    (mode: ProjectSortMode) => {
      onChange(mode);
      setOpen(false);
      triggerRef.current?.focus();
    },
    [onChange],
  );

  return (
    <div ref={rootRef} className="relative flex shrink-0 items-center gap-2">
      <span className="text-sm text-[var(--muted)]">Sort by</span>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Sort projects by ${triggerLabel}`}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)]/80 px-3 py-2 text-sm font-medium text-[var(--foreground)] transition hover:border-[var(--foreground)]/15 hover:bg-[var(--surface-hover)]/50"
      >
        {triggerLabel}
        <ChevronDownIcon className={`shrink-0 opacity-80 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <ul
          role="listbox"
          aria-label="Sort projects"
          className="absolute right-0 top-full z-50 mt-1 min-w-[12.5rem] rounded-xl border border-[var(--sidebar-border)] bg-[var(--surface)] py-1 shadow-lg ring-1 ring-black/20"
        >
          {MODES.map((m) => {
            const selected = m.id === value;
            return (
              <li key={m.id} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => pick(m.id)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm text-[var(--foreground)] transition hover:bg-[var(--surface-hover)]"
                >
                  <span>{m.menuLabel}</span>
                  {selected ? <CheckIcon className="shrink-0 text-[var(--foreground)]" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
