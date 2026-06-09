import { SMART_SEARCH_DEFAULT_MODEL_NAME } from "@/lib/smart-search-shared";

/**
 * Models non-admins may pull from the in-app “Download models” recommended list.
 * Keep in sync with {@link RECOMMENDED} in `GetModelsModal.tsx`.
 */
export const RECOMMENDED_OLLAMA_PULL_MODEL_NAMES = [
  "gpt-oss:20b",
  "gemma4:e4b",
  "gemma4:26b",
  SMART_SEARCH_DEFAULT_MODEL_NAME,
] as const;

export const RECOMMENDED_OLLAMA_PULL_MODEL_NAME_SET = new Set<string>(RECOMMENDED_OLLAMA_PULL_MODEL_NAMES);

export function isRecommendedOllamaPullModel(name: string): boolean {
  return RECOMMENDED_OLLAMA_PULL_MODEL_NAME_SET.has(name.trim());
}
