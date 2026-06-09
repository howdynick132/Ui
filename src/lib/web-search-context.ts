import type { SearxngResult } from "@/lib/searxng-client";

const MAX_CONTEXT_CHARS = 12_000;

/** System message injected before the final user turn when web search ran. */
export function formatWebSearchContextBlock(results: SearxngResult[]): string {
  if (!results.length) {
    return "Web search returned no usable results for this turn. Answer from general knowledge and say so briefly if needed.";
  }
  const lines: string[] = [
    "The following are web search result snippets for this turn. Summarize them for the user; do not ask them to open URLs or pages.",
    "Use the snippets when relevant; cite sources by title or domain if helpful.",
    "",
  ];
  let used = 0;
  for (let i = 0; i < results.length; i++) {
    const r = results[i]!;
    const chunk = `${i + 1}. ${r.title}\n   URL: ${r.url}\n   ${r.content}\n\n`;
    if (used + chunk.length > MAX_CONTEXT_CHARS) break;
    lines.push(chunk);
    used += chunk.length;
  }
  return lines.join("\n");
}
