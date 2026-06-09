import type { OllamaChatMessage } from "@/lib/ollama";

const DEFAULT_MAX = 14_000;
const SYSTEM_MAX = 4_000;

/**
 * Instructions for models that derive search queries from chat history.
 * Kept in one place for web search and deep research.
 */
export const SEARCH_QUERY_CONTEXT_RELEVANCE_RULES = `Context relevance (critical):
- You may see prior turns in the conversation. Use ONLY details that clearly help answer the user's CURRENT information need (usually reflected in the latest user message, or the research topic at hand).
- Ignore unrelated earlier topics unless the user explicitly ties them to this request (for example, a long unrelated thread should not change your search keywords).
- Search queries must reflect what is needed NOW: entities, constraints, time, and place relevant to the active question — not historical tangents.`;

/**
 * Turn chat messages into a single text block for search-query models.
 * Drops leading (oldest) dialogue when over budget so recent turns stay.
 */
export function formatMessagesForSearchContext(
  messages: OllamaChatMessage[] | undefined,
  options?: { maxChars?: number }
): string {
  const maxChars = options?.maxChars ?? DEFAULT_MAX;
  if (!messages?.length) return "";

  const systemParts: string[] = [];
  const dialogue: string[] = [];

  for (const m of messages) {
    const c = typeof m.content === "string" ? m.content : "";
    if (m.role === "system") {
      if (c.trim()) systemParts.push(c.trim());
    } else if (m.role === "user" || m.role === "assistant") {
      const label = m.role === "user" ? "User" : "Assistant";
      dialogue.push(`${label}: ${c}`);
    }
  }

  let systemBlock = "";
  if (systemParts.length) {
    const joined = systemParts.join("\n\n---\n\n");
    const sys =
      joined.length > SYSTEM_MAX ? `${joined.slice(0, SYSTEM_MAX - 1)}…` : joined;
    systemBlock = `System / profile context (use only if relevant to the current question):\n${sys}\n\n`;
  }

  let dialogueText = dialogue.join("\n\n");
  const budget = Math.max(0, maxChars - systemBlock.length);
  if (dialogueText.length > budget) {
    dialogueText =
      "…[earlier conversation truncated — oldest turns omitted]\n\n" + dialogueText.slice(-(budget - 55));
  }

  return (systemBlock + "Conversation:\n" + dialogueText).trim();
}
