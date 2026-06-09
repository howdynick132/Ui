/**
 * Normalize streamed / persisted model output so react-markdown can render
 * tables, lists, headings, and line breaks reliably.
 */
export function normalizeModelMarkdown(text: string): string {
  if (!text) return text;
  return text
    .replace(/\r\n/g, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\s*Now produce (the )?answer\.?\s*/gi, "\n\n")
    .replace(/\s*produce (the )?answer\.?\s*/gi, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n");
}

/** True when text contains block-level markdown the UI should preserve verbatim. */
export function hasMarkdownBlockStructure(text: string): boolean {
  return (
    /^\|.+\|/m.test(text) ||
    /^```/m.test(text) ||
    /^\s{0,3}[-*+]\s+/m.test(text) ||
    /^\s{0,3}\d+\.\s+/m.test(text) ||
    /^#{1,6}\s+/m.test(text)
  );
}
