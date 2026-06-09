/**
 * While the model streams, an odd number of ``` line fences makes the parser treat
 * the rest of the buffer as one fenced code block — a full-width bordered <pre>.
 * Temporarily close the fence for rendering; the final message uses raw stored text.
 */
export function balanceStreamingMarkdownFences(content: string): string {
  if (!content) return content;
  const lines = content.split("\n");
  let fences = 0;
  for (const line of lines) {
    if (/^\s*```[\w.#+-]*\s*$/.test(line)) fences++;
  }
  if (fences % 2 === 0) return content;
  return `${content}\n\`\`\``;
}
