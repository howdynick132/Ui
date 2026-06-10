"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

function ChevronDown({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden
    >
      <path
        d="M3 4.5L6 7.5L9 4.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
      <path
        d="M2.5 7L5.5 10L11.5 3.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export type SettingsDropdownOption<T extends string> = {
  value: T;
  label: string;
};

type MenuPos = { left: number; top: number; width: number };

function computeMenuPos(
  trigger: HTMLElement,
  menuMinWidth: number,
  menuMaxHeight: number,
  optionCount: number
): MenuPos {
  const r = trigger.getBoundingClientRect();
  const width = Math.max(menuMinWidth, Math.ceil(r.width));
  let left = r.right - width;
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
  let top = r.bottom + 6;
  const estimatedHeight = Math.min(optionCount * 40 + 12, menuMaxHeight);
  if (top + estimatedHeight > window.innerHeight - 8) {
    top = Math.max(8, r.top - estimatedHeight - 6);
  }
  return { left, top, width };
}

export function SettingsDropdown<T extends string>({
  value,
  options,
  onChange,
  disabled,
  ariaLabel,
  menuMinWidth = 168,
  menuMaxHeight = 280,
}: {
  value: T;
  options: SettingsDropdownOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel: string;
  menuMinWidth?: number;
  menuMaxHeight?: number;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const listId = useId();

  const selected = options.find((o) => o.value === value);

  const reposition = () => {
    if (!triggerRef.current) return;
    setPos(computeMenuPos(triggerRef.current, menuMinWidth, menuMaxHeight, options.length));
  };

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    reposition();
  }, [open, options.length, menuMinWidth, menuMaxHeight]);

  useEffect(() => {
    if (!open) return;
    function onResize() {
      reposition();
    }
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
  }, [open, options.length, menuMinWidth, menuMaxHeight]);

  useEffect(() => {
    if (!open) return;

    function onPointer(e: MouseEvent) {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }

    // Defer so the opening click does not immediately close the menu.
    const timer = window.setTimeout(() => {
      document.addEventListener("mousedown", onPointer);
      document.addEventListener("keydown", onKey);
    }, 0);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggleOpen(e: React.MouseEvent) {
    e.stopPropagation();
    if (disabled) return;
    if (open) {
      setOpen(false);
      return;
    }
    if (triggerRef.current) {
      setPos(computeMenuPos(triggerRef.current, menuMinWidth, menuMaxHeight, options.length));
    }
    setOpen(true);
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={toggleOpen}
        className="settings-dropdown-trigger"
      >
        <span className="settings-dropdown-value">{selected?.label ?? value}</span>
        <ChevronDown className="settings-dropdown-chevron" />
      </button>
      {open && pos && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              id={listId}
              role="listbox"
              aria-label={ariaLabel}
              className="settings-dropdown-menu"
              style={{
                position: "fixed",
                left: pos.left,
                top: pos.top,
                width: pos.width,
                maxHeight: menuMaxHeight,
                zIndex: "var(--z-modal-nested)",
              }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              {options.map((opt) => {
                const active = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={active}
                    title={opt.label}
                    className={`settings-dropdown-option ${active ? "settings-dropdown-option-active" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(false);
                      if (opt.value !== value) onChange(opt.value);
                    }}
                  >
                    <span className="settings-dropdown-option-label">{opt.label}</span>
                    {active ? <CheckIcon className="settings-dropdown-check" /> : null}
                  </button>
                );
              })}
            </div>,
            document.body
          )
        : null}
    </>
  );
}
