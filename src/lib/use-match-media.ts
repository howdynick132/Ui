"use client";

import { useSyncExternalStore } from "react";

/**
 * Subscribes to a media query. Server snapshot is `true` (desktop) to align with AppShell SSR.
 */
export function useMatchMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => true
  );
}
