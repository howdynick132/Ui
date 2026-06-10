import type { AppConfig } from "@prisma/client";
import {
  searxngLanguageFromConfig,
  searxngSearch,
  webSearchResultLimit,
  type SearxngResult,
  type SearxngSearchOutcome,
} from "@/lib/searxng-client";
import { resolveReachableSearxngBaseUrl } from "@/lib/searxng-resolve";
import { generateWebSearchQueries } from "@/lib/web-search-query";
import { ollamaKeepAliveFromAppConfigMinutes, type OllamaChatMessage } from "@/lib/ollama";
import { formatWebSearchContextBlock } from "@/lib/web-search-context";

export type WebSearchOrchestration = {
  queries: string[];
  outcome: SearxngSearchOutcome;
  contextSystemMessage: string;
};

function mergeByUrl(slices: SearxngResult[], max: number): SearxngResult[] {
  const seen = new Set<string>();
  const out: SearxngResult[] = [];
  for (const r of slices) {
    const k = r.url;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
    if (out.length >= max) break;
  }
  return out;
}

export async function runWebSearchForMessage(
  cfg: AppConfig,
  ollamaBase: string,
  model: string,
  userMessage: string,
  conversationMessages: OllamaChatMessage[] | undefined,
  numCtx: number,
  userSearchResultsAmount?: string | null
): Promise<WebSearchOrchestration> {
  const baseUrl = await resolveReachableSearxngBaseUrl(cfg);
  const limit = webSearchResultLimit(userSearchResultsAmount ?? cfg.webSearchAmount ?? "normal");
  const language = searxngLanguageFromConfig(
    cfg.webSearchRegionMode ?? "auto",
    cfg.webSearchRegion
  );
  const safesearch = Math.min(2, Math.max(0, cfg.webSearchSafeSearch ?? 1));

  const keepAlive = ollamaKeepAliveFromAppConfigMinutes(cfg.ollamaModelKeepAliveMinutes);
  const queries = await generateWebSearchQueries(
    ollamaBase,
    model,
    userMessage,
    conversationMessages,
    numCtx,
    keepAlive
  );

  const perQuery = Math.max(3, Math.ceil(limit / Math.max(1, queries.length)));
  const all: SearxngResult[] = [];
  const errors: string[] = [];
  let rawTotal = 0;

  for (const q of queries) {
    const query = typeof q === "string" ? q.trim() : "";
    if (!query) continue;
    const part = await searxngSearch({
      baseUrl,
      query,
      language,
      safesearch,
      limit: perQuery,
    });
    rawTotal += part.rawResultCount;
    all.push(...part.results);
    if (part.error) errors.push(part.error);
  }

  const merged = mergeByUrl(all, limit);
  const hosts = new Set<string>();
  for (const r of merged) {
    try {
      hosts.add(new URL(r.url).hostname);
    } catch {
      /* ignore */
    }
  }

  const outcome: SearxngSearchOutcome = {
    results: merged,
    uniqueHosts: hosts.size,
    rawResultCount: rawTotal,
    error: errors.length ? errors[0] : undefined,
  };

  return {
    queries,
    outcome,
    contextSystemMessage: formatWebSearchContextBlock(merged),
  };
}
