/** Ollama tag; keep in sync with `DEFAULT_SMART_SEARCH_MODEL` and `SMART_SEARCH_MODEL` default. */
export const SMART_SEARCH_DEFAULT_MODEL_NAME = "gemma4:e2b" as const;

export const SMART_SEARCH_RECENCY = ["week", "month", "year", "year_or_more"] as const;
export type SmartSearchRecency = (typeof SMART_SEARCH_RECENCY)[number];

export type SmartSearchBuckets = {
  exact: string[];
  similar: string[];
  unrelated: string[];
};

export const SMART_SEARCH_RECENCY_LABELS: Record<SmartSearchRecency, string> = {
  week: "Past week",
  month: "Past month",
  year: "Past year",
  year_or_more: "All chats",
};
