/** Normalized capability tags we show in the model picker (order is fixed). */
export const MODEL_DISPLAY_CAP_ORDER = ["thinking", "tools", "vision"] as const;
export type ModelDisplayCapability = (typeof MODEL_DISPLAY_CAP_ORDER)[number];

/**
 * Map Ollama `/api/show` `capabilities` strings to display kinds.
 * Thinking, tools, and vision only; `completion`, `audio`, etc. are ignored for icons.
 */
export function orderedDisplayCapabilities(ollamaCaps: string[] | undefined): ModelDisplayCapability[] {
  if (!ollamaCaps?.length) return [];
  const norm = new Set(ollamaCaps.map((c) => c.toLowerCase().trim()).filter(Boolean));
  const set = new Set<ModelDisplayCapability>();
  for (const c of norm) {
    if (c === "thinking" || c === "reasoning") set.add("thinking");
    else if (c === "tools" || c === "tool") set.add("tools");
    else if (c === "vision" || c === "visual" || c === "multimodal") set.add("vision");
  }
  return MODEL_DISPLAY_CAP_ORDER.filter((k) => set.has(k));
}

export function hasPickerCapabilityIcons(ollamaCaps: string[] | undefined): boolean {
  return orderedDisplayCapabilities(ollamaCaps).length > 0;
}
