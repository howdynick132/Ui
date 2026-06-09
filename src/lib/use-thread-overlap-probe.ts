"use client";

import type { RefObject } from "react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

const CHAT_THREAD_MEASURE_SELECTOR = "[data-chat-measure-block]";

function rectsOverlap(a: DOMRectReadOnly, b: DOMRectReadOnly): boolean {
  return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
}

/**
 * True when any `[data-chat-measure-block]` inside `scrollRef` intersects the
 * probe element’s screen rect (wrap the model picker; overlap uses that column’s bounds in viewport space).
 */
export function useThreadOverlapProbe(
  scrollRef: RefObject<HTMLElement | null>,
  probeRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  layoutKey: string
): boolean {
  const [overlap, setOverlap] = useState(false);
  const rafRef = useRef<number | null>(null);

  const check = useCallback(() => {
    if (!enabled) {
      setOverlap(false);
      return;
    }
    const scroll = scrollRef.current;
    const probe = probeRef.current;
    if (!scroll || !probe) {
      setOverlap(false);
      return;
    }
    const p = probe.getBoundingClientRect();
    if (p.height < 1 || p.width < 1) {
      setOverlap(false);
      return;
    }

    const nodes = scroll.querySelectorAll(CHAT_THREAD_MEASURE_SELECTOR);
    let hit = false;
    for (let i = 0; i < nodes.length; i++) {
      const r = (nodes[i] as HTMLElement).getBoundingClientRect();
      if (rectsOverlap(r, p)) {
        hit = true;
        break;
      }
    }
    setOverlap(hit);
  }, [enabled, scrollRef, probeRef]);

  useLayoutEffect(() => {
    if (!enabled) {
      setOverlap(false);
      return;
    }
    const scroll = scrollRef.current;
    if (!scroll) return;

    const schedule = () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        check();
      });
    };

    schedule();
    const roScroll = new ResizeObserver(schedule);
    roScroll.observe(scroll);
    if (typeof window !== "undefined") {
      window.addEventListener("resize", schedule);
    }
    scroll.addEventListener("scroll", schedule, { passive: true });

    const probe = probeRef.current;
    let roProbe: ResizeObserver | null = null;
    if (probe) {
      roProbe = new ResizeObserver(schedule);
      roProbe.observe(probe);
    }

    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      roScroll.disconnect();
      roProbe?.disconnect();
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", schedule);
      }
      scroll.removeEventListener("scroll", schedule);
    };
  }, [enabled, layoutKey, check, scrollRef, probeRef]);

  return overlap;
}
