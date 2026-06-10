import { ollamaInferenceFetch } from "@/lib/ollama-inference-concurrency";
import type { OllamaChatMessage } from "@/lib/ollama";
import {
  formatMessagesForSearchContext,
  SEARCH_QUERY_CONTEXT_RELEVANCE_RULES,
} from "@/lib/search-query-conversation-context";

function extractJsonArray(text: string): string[] | null {
  const t = text.trim();
  const start = t.indexOf("[");
  const end = t.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(t.slice(start, end + 1)) as unknown;
    if (!Array.isArray(parsed)) return null;
    const out = parsed
      .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      .map((x) => x.trim())
      .slice(0, 3);
    return out.length ? out : null;
  } catch {
    return null;
  }
}

/**
 * Ask the chat model (non-stream) for 1–3 short web search queries.
 * When `conversationMessages` is set (same stack as the main chat), queries follow the thread
 * but should ignore unrelated earlier topics per {@link SEARCH_QUERY_CONTEXT_RELEVANCE_RULES}.
 */
export async function generateWebSearchQueries(
  ollamaBase: string,
  model: string,
  userMessage: string,
  conversationMessages: OllamaChatMessage[] | undefined,
  numCtx: number,
  keepAlive: string
): Promise<string[]> {
  const trimmed = userMessage.trim().slice(0, 4000);
  if (!trimmed) return ["conversation context"];

  const formatted = formatMessagesForSearchContext(conversationMessages);
  const userBlob = formatted
    ? `${formatted}\n\n---\n\nLatest user message (prioritize resolving this; use earlier turns only when clearly relevant):\n${trimmed}`
    : trimmed;

  const system = `You output ONLY a JSON array of 1 to 3 short web search query strings (no markdown, no explanation).
Each string should be what someone would type into a search engine to find facts useful for answering the user.
Example: ["weather Paris today","Paris France forecast"]

${SEARCH_QUERY_CONTEXT_RELEVANCE_RULES}

Rules:
- JSON array only, double-quoted strings.
- English queries unless the user wrote in another language (then match their language).
- No duplicate queries.`;

  const messages: OllamaChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: userBlob },
  ];

  try {
    const res = await ollamaInferenceFetch(`${ollamaBase.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        messages,
        options: { temperature: 0.15, num_predict: 180, num_ctx: numCtx },
        keep_alive: keepAlive,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const first = trimmed.split(/\r?\n/)[0];
      const line = (first?.trim() ?? "").slice(0, 200);
      return [line || trimmed.slice(0, 200) || "search"];
    }

    const data = (await res.json()) as {
      message?: { content?: string };
    };
    const raw = data.message?.content ?? "";
    const parsed = extractJsonArray(raw);
    if (parsed?.length) return parsed;
  } catch {
    /* fall through */
  }

  const first = trimmed.split(/\r?\n/)[0];
  const line = (first?.trim() ?? "").slice(0, 200);
  return [line || trimmed.slice(0, 200) || "search"];
}
