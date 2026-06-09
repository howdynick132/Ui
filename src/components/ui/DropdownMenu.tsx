"use client";

import * as React from "react";
import { createPortal } from "react-dom";

export type DropdownMenuItem = {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
};

type DropdownMenuProps = {
  open: boolean;
  onClose: () => void;
  items: DropdownMenuItem[];
  anchorRef: React.RefObject<HTMLElement | null>;
  align?: "start" | "end";
  width?: number;
  ariaLabel?: string;
};

export function DropdownMenu({
  open,
  onClose,
  items,
  anchorRef,
  align = "end",
  width = 176,
  ariaLabel = "Menu",
}: DropdownMenuProps) {
  const menuRef = React.useRef<HTMLDivElement>(null);
  const [pos, setPos] = React.useState<{ left: number; top: number } | null>(null);

  React.useLayoutEffect(() => {
    if (!open || !anchorRef.current) {
      setPos(null);
      return;
    }
    const r = anchorRef.current.getBoundingClientRect();
    const menuHeight = items.length * 44 + 8;
    let left = align === "end" ? r.right - width : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    let top = r.bottom + 4;
    if (top + menuHeight > window.innerHeight - 8) {
      top = Math.max(8, r.top - menuHeight - 4);
    }
    setPos({ left, top });
  }, [open, items.length, align, width, anchorRef]);

  React.useEffect(() => {
    if (!open) return;
    function onPointer(e: MouseEvent) {
      const t = e.target as Node;
      if (
        menuRef.current?.contains(t) ||
        anchorRef.current?.contains(t)
      ) {
        return;
      }
      onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, anchorRef]);

  if (!open || !pos || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={ariaLabel}
      className="ui-menu py-1 [animation:scale-in_150ms_ease-out]"
      style={{
        position: "fixed",
        left: pos.left,
        top: pos.top,
        width,
        zIndex: 1200,
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          className={`ui-menu-item ${item.danger ? "ui-menu-item-danger" : ""} disabled:opacity-40`}
          onClick={() => {
            onClose();
            item.onClick();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>,
    document.body
  );
}
