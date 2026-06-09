"use client";

import { useEffect, useId, useRef, useState } from "react";

function readChatTheme(): "dark" | "light" {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

/**
 * Renders a Mermaid diagram from a fenced ```mermaid block. Lazy-loads mermaid on demand.
 */
export function MermaidDiagram({ chart }: { chart: string }) {
  const reactId = useId().replace(/:/g, "");
  const seq = useRef(0);
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const render = async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        const theme = readChatTheme();
        mermaid.initialize({
          startOnLoad: false,
          theme: theme === "dark" ? "dark" : "default",
          securityLevel: "loose",
          fontFamily: "var(--font-geist-sans), system-ui, sans-serif",
        });
        seq.current += 1;
        const id = `mermaid-${reactId}-${seq.current}`;
        const { svg: out } = await mermaid.render(id, chart.trim());
        if (!cancelled) setSvg(out);
      } catch {
        if (!cancelled) setSvg(null);
      }
    };

    void render();

    const obs = new MutationObserver(() => {
      void render();
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    return () => {
      cancelled = true;
      obs.disconnect();
    };
  }, [chart, reactId]);

  return (
    <div
      className="my-3 min-h-[2.5rem] overflow-x-auto rounded-xl border border-[var(--sidebar-border)] bg-[var(--inset)] p-3 [&_svg]:mx-auto [&_svg]:max-w-full"
      {...(svg ? { dangerouslySetInnerHTML: { __html: svg } } : {})}
    />
  );
}
