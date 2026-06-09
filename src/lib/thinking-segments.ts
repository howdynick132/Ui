/** Split live/persisted thinking into pre-search and post-search segments. */
export function resolveLiveThinkingSegments(
  streamThinking: string,
  streamThinkingBeforeSearch: string | null,
  hasSearchFlow: boolean
): { pre: string; post: string } {
  if (!hasSearchFlow) return { pre: streamThinking.trim(), post: "" };
  const before = (streamThinkingBeforeSearch ?? "").trim();
  const full = streamThinking.trim();
  if (!before) return { pre: "", post: full };
  if (full.startsWith(before)) {
    return { pre: before, post: full.slice(before.length).trim() };
  }
  return { pre: before, post: full === before ? "" : full };
}

/** Best-effort post-search thinking from latched + live full thinking (never shrinks). */
export function resolvePostSearchThinkingText(
  fullThinking: string,
  thinkingBeforeSearch: string | null,
  latchedPost: string | null,
  hasSearchFlow: boolean
): string {
  const latched = (latchedPost ?? "").trim();
  const { post: derived } = resolveLiveThinkingSegments(
    fullThinking,
    thinkingBeforeSearch,
    hasSearchFlow
  );
  const derivedPost = derived.trim();
  if (!latched) return derivedPost;
  if (!derivedPost) return latched;
  return growThinkingSegment(latched, derivedPost);
}

/** Grow a thinking segment monotonically; never shrinks when the model stream changes. */
export function growThinkingSegment(existing: string, candidate: string): string {
  const c = candidate.trim();
  if (!c) return existing.trim();
  const prev = existing.trim();
  if (!prev) return c;
  if (c.startsWith(prev)) return c;
  if (prev.startsWith(c)) return prev;
  if (prev.includes(c)) return prev;
  return `${prev}\n\n${c}`;
}
