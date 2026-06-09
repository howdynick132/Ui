"use client";

import * as React from "react";
import { createPortal } from "react-dom";

type ModalShellProps = {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** z-index tier */
  tier?: "modal" | "high" | "nested" | "toast";
  className?: string;
  panelClassName?: string;
  /** Disable backdrop click to close */
  persistent?: boolean;
  /** Disable escape to close */
  disableEscape?: boolean;
  role?: "dialog" | "alertdialog";
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
};

const Z_TIER: Record<NonNullable<ModalShellProps["tier"]>, string> = {
  modal: "var(--z-modal)",
  high: "var(--z-modal-high)",
  nested: "var(--z-modal-nested)",
  toast: "var(--z-toast)",
};

export function ModalShell({
  open,
  onClose,
  children,
  tier = "modal",
  className = "",
  panelClassName = "",
  persistent = false,
  disableEscape = false,
  role = "dialog",
  "aria-labelledby": ariaLabelledby,
  "aria-describedby": ariaDescribedby,
}: ModalShellProps) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const prevFocusRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => {
      const focusable = panelRef.current?.querySelector<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      focusable?.focus();
    }, 0);
    return () => window.clearTimeout(t);
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !disableEscape) {
        e.preventDefault();
        onClose();
      }
      if (e.key === "Tab" && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, disableEscape]);

  React.useEffect(() => {
    if (!open && prevFocusRef.current) {
      prevFocusRef.current.focus();
      prevFocusRef.current = null;
    }
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={`fixed inset-0 flex items-center justify-center bg-[var(--overlay)] p-4 backdrop-blur-[2px] [animation:fade-in_150ms_ease-out] ${className}`}
      style={{ zIndex: Z_TIER[tier] as unknown as number }}
      role="presentation"
      onClick={() => !persistent && onClose()}
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal
        aria-labelledby={ariaLabelledby}
        aria-describedby={ariaDescribedby}
        className={`[animation:scale-in_220ms_cubic-bezier(0.16,1,0.3,1)] ${panelClassName}`}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}
