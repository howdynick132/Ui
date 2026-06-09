/** Human-readable summary for the collapsible thinking row (persisted or live). */
export function thoughtSummaryFromMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "Thought";
  const sec = ms / 1000;
  if (sec < 1) return "Thought for less than a second";
  const s = Math.round(sec);
  return s === 1 ? "Thought for 1 second" : `Thought for ${s} seconds`;
}

export function thoughtSummaryLabel(meta: Record<string, unknown> | null): string {
  const raw = meta?.thinkingDurationMs;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return "Thought";
  return thoughtSummaryFromMs(raw);
}

export function postSearchThoughtSummaryLabel(
  meta: Record<string, unknown> | null,
  durationMs?: number | null
): string {
  const bridged = durationMs;
  if (typeof bridged === "number" && Number.isFinite(bridged) && bridged >= 0) {
    return thoughtSummaryFromMs(bridged);
  }
  const raw = meta?.postSearchThinkingDurationMs;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
    return thoughtSummaryFromMs(raw);
  }
  return thoughtSummaryLabel(meta);
}
