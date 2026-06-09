"use client";

import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

export const CHAT_COMPOSER_TEXTAREA_MAX_H = 220;
export const CHAT_COMPOSER_TEXTAREA_MIN_H = 40;
export const CHAT_COMPOSER_LINE_FUDGE_PX = 4;

/** @deprecated */
export const CHAT_COMPOSER_EXPANDED_TEXTAREA_MIN_H = 56;
/** @deprecated */
export const CHAT_COMPOSER_STACKED_TEXTAREA_MIN_H = 56;
export type ComposerLayoutMode = "inline" | "expanded";

export function measureComposerSingleLineHeight(el: HTMLTextAreaElement): number {
  const style = window.getComputedStyle(el);
  const lineHeight = parseFloat(style.lineHeight);
  const paddingTop = parseFloat(style.paddingTop);
  const paddingBottom = parseFloat(style.paddingBottom);
  const line =
    Number.isFinite(lineHeight) && lineHeight > 0
      ? lineHeight
      : parseFloat(style.fontSize) * 1.45;
  return Math.ceil(line + paddingTop + paddingBottom);
}

export type UseChatComposerOptions = {
  /** Tools armed — keep expanded until cleared. */
  forceExpanded?: boolean;
  /** Bump after send to collapse when input is empty. */
  layoutResetKey?: number;
};

/**
 * One textarea, one shell. `expanded` toggles CSS grid only (no remount).
 * Expand when content exceeds one line at compact width; collapse only when empty.
 */
export function useChatComposer(
  value: string,
  options: UseChatComposerOptions = {}
): {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  expanded: boolean;
  textareaScrollY: boolean;
  shellRef: RefObject<HTMLDivElement | null>;
} {
  const { forceExpanded = false, layoutResetKey = 0 } = options;
  const shellRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [textareaScrollY, setTextareaScrollY] = useState(false);

  const sync = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;

    const isExpanded = forceExpanded || expanded;

    el.style.height = "auto";
    const scrollH = el.scrollHeight;

    if (!isExpanded) {
      const linePx =
        parseFloat(window.getComputedStyle(el).lineHeight) ||
        measureComposerSingleLineHeight(el);
      if (scrollH > linePx + CHAT_COMPOSER_LINE_FUDGE_PX || value.includes("\n")) {
        setExpanded(true);
        return;
      }
      el.style.removeProperty("height");
      el.style.overflowY = "hidden";
      setTextareaScrollY(false);
      return;
    }

    const minH = Math.max(
      measureComposerSingleLineHeight(el),
      CHAT_COMPOSER_TEXTAREA_MIN_H
    );
    const h = Math.min(Math.max(scrollH, minH), CHAT_COMPOSER_TEXTAREA_MAX_H);
    el.style.height = `${h}px`;
    setTextareaScrollY(scrollH > CHAT_COMPOSER_TEXTAREA_MAX_H);
    el.style.overflowY = scrollH > CHAT_COMPOSER_TEXTAREA_MAX_H ? "auto" : "hidden";

    if (!forceExpanded && !value.trim()) {
      setExpanded(false);
    }
  }, [expanded, forceExpanded, value]);

  useLayoutEffect(() => {
    setExpanded(false);
  }, [layoutResetKey]);

  useLayoutEffect(() => {
    if (forceExpanded) {
      setExpanded(true);
    }
  }, [forceExpanded]);

  useLayoutEffect(() => {
    sync();
  }, [sync]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => sync());
    ro.observe(el);
    return () => ro.disconnect();
  }, [sync]);

  const isExpanded = forceExpanded || expanded;

  return { textareaRef, expanded: isExpanded, textareaScrollY, shellRef };
}

/** @deprecated Use {@link useChatComposer}. */
export function useChatComposerTextarea(
  value: string,
  options: UseChatComposerOptions & Record<string, unknown> = {}
): {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  layoutMode: ComposerLayoutMode;
  textareaScrollY: boolean;
  shellRef: RefObject<HTMLDivElement | null>;
} {
  const { textareaRef, expanded, textareaScrollY, shellRef } = useChatComposer(value, options);
  return {
    textareaRef,
    layoutMode: expanded ? "expanded" : "inline",
    textareaScrollY,
    shellRef,
  };
}

/** @deprecated */
export function useComposerLayoutResetter(): {
  resetLayout: () => void;
  layoutResetKey: number;
} {
  const [layoutResetKey, setLayoutResetKey] = useState(0);
  const resetLayout = useCallback(() => setLayoutResetKey((k) => k + 1), []);
  return { resetLayout, layoutResetKey };
}

/** @deprecated */
export function useAutosizeComposerTextarea(
  value: string,
  _options?: unknown
): RefObject<HTMLTextAreaElement | null> {
  const { textareaRef } = useChatComposer(value);
  return textareaRef;
}

/** @deprecated */
export function useComposerTextareaNeedsVerticalScroll(): boolean {
  return false;
}

/** @deprecated */
export function useComposerPinsToolbarToBottom(): boolean {
  return false;
}
