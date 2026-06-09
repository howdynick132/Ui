"use client";

import {
  GlobeIcon,
  PlusIcon,
  RegenerateIcon,
  SendArrowIcon,
  ShorterResponseIcon,
} from "@/components/ui/ComposerIcons";
import type { WebSearchMode } from "@/lib/web-search-mode";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

export type RegenerateOptions = {
  style: "retry" | "details" | "concise";
  instruction?: string;
  webSearch?: boolean;
  webSearchMode?: WebSearchMode;
};

type RegenerateMenuProps = {
  open: boolean;
  anchorRef: RefObject<HTMLButtonElement | null>;
  modelLabel: string;
  webSearchEnabled: boolean;
  /** null = original had no web search; otherwise the mode used for that response. */
  originalWebSearchMode: WebSearchMode | null;
  onClose: () => void;
  onSelect: (options: RegenerateOptions) => void;
};

function formatModelLabel(name: string): string {
  const t = name.trim();
  if (!t) return t;
  return t[0]!.toUpperCase() + t.slice(1);
}

export function RegenerateMenu({
  open,
  anchorRef,
  modelLabel,
  webSearchEnabled,
  originalWebSearchMode,
  onClose,
  onSelect,
}: RegenerateMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [instruction, setInstruction] = useState("");
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      setInstruction("");
      return;
    }
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const menuWidth = 300;
    const menuHeight = 380;
    let top = rect.bottom + 6;
    let left = rect.left;
    if (top + menuHeight > window.innerHeight - 12) {
      top = Math.max(12, rect.top - menuHeight - 6);
    }
    if (left + menuWidth > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - menuWidth - 12);
    }
    setPosition({ top, left });
    inputRef.current?.focus();
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    }
    const id = window.setTimeout(() => {
      document.addEventListener("pointerdown", onPointerDown);
    }, 0);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, anchorRef, onClose]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !mounted || !position) return null;

  function submitInstruction() {
    const text = instruction.trim();
    if (!text) return;
    onSelect({ style: "retry", instruction: text });
  }

  const label = formatModelLabel(modelLabel);

  const primaryRetryLabel =
    originalWebSearchMode === "detailed"
      ? "Regenerate (Detailed Search)"
      : originalWebSearchMode === "normal"
        ? "Regenerate (Normal Search)"
        : "Try again";

  const primaryRetryOptions: RegenerateOptions =
    originalWebSearchMode != null
      ? { style: "retry", webSearch: true, webSearchMode: originalWebSearchMode }
      : { style: "retry" };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      className="fixed z-[200] w-[min(100vw-1.5rem,300px)] overflow-hidden rounded-xl border border-[var(--sidebar-border)] bg-[var(--panel)] py-1 shadow-xl"
      style={{ top: position.top, left: position.left }}
    >
      <div className="border-b border-[var(--sidebar-border)] px-2 py-2">
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            submitInstruction();
          }}
        >
          <input
            ref={inputRef}
            type="text"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="Ask to change response"
            className="min-w-0 flex-1 rounded-lg border border-[var(--sidebar-border)] bg-[var(--inset)] px-2.5 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] focus:border-[var(--foreground)]/25 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!instruction.trim()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--foreground)] text-[var(--background)] disabled:opacity-40"
            aria-label="Submit change request"
          >
            <SendArrowIcon className="h-4 w-4" />
          </button>
        </form>
      </div>
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
        onClick={() => onSelect(primaryRetryOptions)}
      >
        <RegenerateIcon className="h-4 w-4 shrink-0" />
        <span className="min-w-0 truncate">
          {primaryRetryLabel}
          {label ? <span className="text-[var(--muted)]"> · {label}</span> : null}
        </span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
        onClick={() => onSelect({ style: "details" })}
      >
        <PlusIcon className="h-4 w-4 shrink-0" />
        Add detail
      </button>
      <button
        type="button"
        role="menuitem"
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
        onClick={() => onSelect({ style: "concise" })}
      >
        <ShorterResponseIcon className="h-4 w-4 shrink-0" />
        More concise
      </button>
      {webSearchEnabled ? (
        <>
          <div className="mx-2 h-px bg-[var(--sidebar-border)]" aria-hidden />
          {originalWebSearchMode == null ? (
            <>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                onClick={() => onSelect({ style: "retry", webSearch: true, webSearchMode: "normal" })}
              >
                <GlobeIcon className="h-4 w-4 shrink-0" />
                Regenerate with Normal Search
              </button>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                onClick={() =>
                  onSelect({ style: "retry", webSearch: true, webSearchMode: "detailed" })
                }
              >
                <GlobeIcon className="h-4 w-4 shrink-0" />
                Regenerate with Detailed Search
              </button>
            </>
          ) : originalWebSearchMode === "normal" ? (
            <>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                onClick={() =>
                  onSelect({ style: "retry", webSearch: true, webSearchMode: "detailed" })
                }
              >
                <GlobeIcon className="h-4 w-4 shrink-0" />
                Regenerate with Detailed Search
              </button>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                onClick={() => onSelect({ style: "retry" })}
              >
                <GlobeIcon className="h-4 w-4 shrink-0" />
                Regenerate without Web Search
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                onClick={() => onSelect({ style: "retry", webSearch: true, webSearchMode: "normal" })}
              >
                <GlobeIcon className="h-4 w-4 shrink-0" />
                Regenerate with Normal Search
              </button>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                onClick={() => onSelect({ style: "retry" })}
              >
                <GlobeIcon className="h-4 w-4 shrink-0" />
                Regenerate without Web Search
              </button>
            </>
          )}
        </>
      ) : null}
    </div>,
    document.body
  );
}
