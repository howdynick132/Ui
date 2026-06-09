"use client";

import { ChatMarkdown } from "@/components/ChatMarkdown";
import { useEffect, useRef, useState } from "react";

type LazyChatMarkdownProps = {
  content: string;
  streaming?: boolean;
};

/**
 * Defers full markdown parse until the block is near the viewport (or while streaming).
 */
export function LazyChatMarkdown({ content, streaming }: LazyChatMarkdownProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [shouldRender, setShouldRender] = useState(Boolean(streaming));

  useEffect(() => {
    if (streaming) {
      setShouldRender(true);
      return;
    }
    const el = rootRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setShouldRender(true);
      },
      { root: null, rootMargin: "240px 0px", threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [streaming]);

  if (!content.trim()) return null;

  return (
    <div ref={rootRef} className="min-h-[0.25rem]">
      {shouldRender ? (
        <ChatMarkdown content={content} streaming={streaming} />
      ) : (
        <p className="whitespace-pre-wrap text-sm text-[var(--muted)] line-clamp-4">{content}</p>
      )}
    </div>
  );
}
