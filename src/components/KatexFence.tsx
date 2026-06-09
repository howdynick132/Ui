"use client";

import katex from "katex";
import { useEffect, useRef } from "react";

type Props = {
  /** Raw TeX (no $ delimiters). */
  math: string;
  /** Display (block) vs inline; fenced ```latex is always display. */
  display?: boolean;
};

/**
 * Renders ```latex / ```tex fences that are not handled by remark/rehype alone.
 */
export function KatexFence({ math, display = true }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      katex.render(math.trim(), el, {
        displayMode: display,
        throwOnError: false,
        strict: "ignore",
      });
    } catch {
      el.textContent = math;
    }
  }, [math, display]);

  return (
    <div
      ref={ref}
      className={`my-3 overflow-x-auto text-[var(--foreground)] [&_.katex]:text-[var(--foreground)] ${
        display ? "text-center" : "inline-block align-middle"
      }`}
    />
  );
}
