"use client";

import type { CSSProperties, ReactNode, RefObject } from "react";
import { forwardRef, useLayoutEffect, useMemo, useRef, useState } from "react";

/** Pixels between measured chrome bottom and first line of scroll content. */
const CHAT_TOP_SCROLL_GAP_PX = 14;
/** Until the bar is measured, keep scroll clear of a typical two-line chrome + safe area. */
const CHAT_TOP_INSET_FALLBACK_PX = 104;
const CHAT_TOP_INSET_MIN_PX = 56;

function measureChromeHeightPx(el: HTMLElement): number {
  return Math.ceil(el.getBoundingClientRect().height);
}

/**
 * Tracks the rendered height of the floating chat header (ResizeObserver + layout).
 * Use the returned pixel value for scroll `paddingTop` and related fades.
 */
export function useChatTopChromeInset(
  measureRef: RefObject<HTMLElement | null>,
  layoutKey: string
): number {
  const [insetPx, setInsetPx] = useState(CHAT_TOP_INSET_FALLBACK_PX);

  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;

    const bump = () => {
      const h = measureChromeHeightPx(el);
      setInsetPx(Math.max(h + CHAT_TOP_SCROLL_GAP_PX, CHAT_TOP_INSET_MIN_PX));
    };

    bump();
    const ro = new ResizeObserver(() => bump());
    ro.observe(el);
    window.addEventListener("resize", bump);
    const id = window.requestAnimationFrame(() => bump());

    return () => {
      window.cancelAnimationFrame(id);
      ro.disconnect();
      window.removeEventListener("resize", bump);
    };
  }, [layoutKey, measureRef]);

  return insetPx;
}

/** Top padding only (always) — driven by measured chrome height. */
export function chatScrollPaddingStyle(insetPx: number): CSSProperties {
  const pad = Math.max(insetPx, CHAT_TOP_INSET_MIN_PX);
  return { paddingTop: pad };
}

function chatScrollMaskFields(insetPx: number): Pick<CSSProperties, "WebkitMaskImage" | "maskImage"> {
  const pad = Math.max(insetPx, CHAT_TOP_INSET_MIN_PX);
  const maskMid = Math.round(pad * 0.34);
  const maskEnd = Math.round(pad + 36);
  const grad = `linear-gradient(to bottom, transparent 0px, rgba(0,0,0,0.52) ${maskMid}px, rgba(0,0,0,1) ${maskEnd}px)`;
  return { WebkitMaskImage: grad, maskImage: grad };
}

/** Padding + top fade mask when thread content actually intrudes under the chrome. */
export function chatScrollSurfaceStyle(insetPx: number): CSSProperties {
  return { ...chatScrollPaddingStyle(insetPx), ...chatScrollMaskFields(insetPx) };
}

/**
 * Gradient scrim over the scroll viewport; height should track measured chrome
 * (e.g. `Math.max(insetPx + 24, 112)`).
 */
export function ChatMobileTopFade({ heightPx }: { heightPx: number }) {
  const h = Math.max(Math.round(heightPx), 96);
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0 z-[28] bg-[linear-gradient(to_bottom,var(--background)_0%,var(--background)_42%,transparent_100%)]"
      style={{ height: h }}
      aria-hidden
    />
  );
}

type ChatFloatingTopBarProps = { left: ReactNode; right?: ReactNode | null };

/** Model row + account: absolutely positioned over the chat, no full-width bar. */
export const ChatFloatingTopBar = forwardRef<HTMLDivElement, ChatFloatingTopBarProps>(
  function ChatFloatingTopBar({ left, right }, ref) {
    return (
      <div
        ref={ref}
        className="pointer-events-none absolute inset-x-0 top-0 z-[35] flex items-start justify-between gap-3 px-4 pb-2 pt-[max(0.625rem,env(safe-area-inset-top,0px))] sm:gap-4 sm:pt-3"
        role="navigation"
        aria-label="Chat controls"
      >
        <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-2 sm:gap-4">
          {left}
        </div>
        {right ? <div className="pointer-events-auto shrink-0">{right}</div> : null}
      </div>
    );
  }
);

type ChatTopMeasureShellProps = {
  /** Changes when anything that can alter floating chrome layout changes. */
  layoutKey: string;
  /** When true, apply scroll-edge mask + taller scrim (e.g. probe detects thread under picker). */
  overlapContent?: boolean;
  left: ReactNode;
  right?: ReactNode | null;
  children: (state: {
    scrollSurfaceStyle: CSSProperties;
    fadeHeightPx: number;
  }) => ReactNode;
};

/**
 * Measures floating header height (ResizeObserver) and passes scroll styles.
 * Optional overlap mode adds the top mask / stronger scrim only when needed.
 */
export function ChatTopMeasureShell({
  layoutKey,
  overlapContent = false,
  left,
  right,
  children,
}: ChatTopMeasureShellProps) {
  const chromeRef = useRef<HTMLDivElement>(null);
  const insetPx = useChatTopChromeInset(chromeRef, layoutKey);
  const scrollSurfaceStyle = useMemo(() => {
    if (overlapContent) return chatScrollSurfaceStyle(insetPx);
    return chatScrollPaddingStyle(insetPx);
  }, [insetPx, overlapContent]);
  const fadeHeightPx = useMemo(
    () => (overlapContent ? Math.max(insetPx + 32, 112) : 0),
    [insetPx, overlapContent]
  );

  return (
    <>
      {overlapContent ? <ChatMobileTopFade heightPx={fadeHeightPx} /> : null}
      <ChatFloatingTopBar ref={chromeRef} left={left} right={right ?? null} />
      {children({ scrollSurfaceStyle, fadeHeightPx })}
    </>
  );
}
