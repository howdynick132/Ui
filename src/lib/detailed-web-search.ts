import type { AppConfig } from "@prisma/client";
import {
  mergeAccumulatedSearchResults,
  runSearchesForQueries,
  takeFreshStepQueries,
} from "@/lib/deep-research-steps";
import { formatWebSearchContextBlock } from "@/lib/web-search-context";
import { generateWebSearchQueries } from "@/lib/web-search-query";
import {
  formatMessagesForSearchContext,
  SEARCH_QUERY_CONTEXT_RELEVANCE_RULES,
} from "@/lib/search-query-conversation-context";
import { ollamaKeepAliveFromAppConfigMinutes, type OllamaChatMessage } from "@/lib/ollama";
import { webSearchResultLimit, type SearxngResult } from "@/lib/searxng-client";

export const DETAILED_WEB_SEARCH_MAX_ROUNDS = 5;
const DETAILED_MAX_SNIPPETS = 24;

export type DetailedSearchDecision = "continue" | "sufficient" | "max_rounds";

export type DetailedSearchActivityPhase =
  | "planning_queries"
  | "searching"
  | "summarizing"
  | "assessing";

export type DetailedSearchActivity = {
  phase: DetailedSearchActivityPhase;
  round: number;
  plannedQueries?: string[];
};

export type DetailedSearchRound = {
  round: number;
  queries: string[];
  sources: Array<{ title: string; url: string }>;
  summary: string;
  decision?: DetailedSearchDecision;
  /** Follow-up queries the model plans to run next (when decision is continue). */
  nextQueries?: string[];
};

export type DetailedWebSearchResult = {
  rounds: DetailedSearchRound[];
  queries: string[];
  siteCount: number;
  contextSystemMessage: string;
  error?: string;
};

export type DetailedSearchProgressEvent = {
  status: "running" | "round" | "complete";
  mode: "detailed";
  rounds: DetailedSearchRound[];
  activeRound?: number;
  queries?: string[];
  siteCount?: number;
  error?: string;
  activity?: DetailedSearchActivity;
};

type DetailedSearchOllamaCtx = {
  numCtx: number;
  keepAlive: string;
  conversationContext?: string;
};

type CoverageAssessment = {
  sufficient: boolean;
  followUpQueries: string[];
};

function ollamaChatText(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const o = data as Record<string, unknown>;
  if (typeof o.response === "string" && o.response.trim()) return o.response.trim();
  const msg = o.message;
  if (msg && typeof msg === "object") {
    const m = msg as Record<string, unknown>;
    const c = typeof m.content === "string" ? m.content.trim() : "";
    if (c) return c;
    const th = typeof m.thinking === "string" ? m.thinking.trim() : "";
    if (th) return th;
  }
  return "";
}

function ollamaChatAssistantContent(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const o = data as Record<string, unknown>;
  const msg = o.message;
  if (msg && typeof msg === "object") {
    const m = msg as Record<string, unknown>;
    if (typeof m.content === "string" && m.content.trim()) return m.content.trim();
  }
  if (typeof o.response === "string" && o.response.trim()) return o.response.trim();
  return "";
}

function extractJsonStringArray(text: string, maxItems: number): string[] | null {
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
      .slice(0, maxItems);
    return out.length ? out : null;
  } catch {
    return null;
  }
}

function parseCoverageAssessment(text: string): CoverageAssessment | null {
  const t = text.trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(t.slice(start, end + 1)) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const o = parsed as Record<string, unknown>;
    const sufficient = o.sufficient === true;
    const raw = o.followUpQueries;
    const followUpQueries: string[] = [];
    if (Array.isArray(raw)) {
      for (const x of raw) {
        if (typeof x === "string" && x.trim()) followUpQueries.push(x.trim());
      }
    }
    return { sufficient, followUpQueries: followUpQueries.slice(0, 3) };
  } catch {
    return null;
  }
}

function resultsToSources(results: SearxngResult[]): Array<{ title: string; url: string }> {
  const seen = new Set<string>();
  const out: Array<{ title: string; url: string }> = [];
  for (const r of results) {
    if (seen.has(r.url)) continue;
    seen.add(r.url);
    out.push({ title: r.title || r.url, url: r.url });
  }
  return out;
}

function uniqueHosts(results: SearxngResult[]): number {
  const hosts = new Set<string>();
  for (const r of results) {
    try {
      hosts.add(new URL(r.url).hostname);
    } catch {
      /* ignore */
    }
  }
  return hosts.size;
}

function formatRoundDigest(results: SearxngResult[]): string {
  if (!results.length) {
    return "Web search returned no usable results for this round.";
  }
  return formatWebSearchContextBlock(results);
}

function excerptFromSnippet(text: string, max = 200): string {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t) return "";
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const period = cut.lastIndexOf(". ");
  return (period > 80 ? cut.slice(0, period + 1) : `${cut.trim()}…`).trim();
}

function fallbackSummaryFromSnippets(results: SearxngResult[]): string {
  if (!results.length) {
    return "This search round returned no usable snippets.";
  }
  const sentences: string[] = [];
  for (const r of results) {
    const excerpt = excerptFromSnippet(r.content, 220);
    if (excerpt.length > 50) {
      sentences.push(excerpt);
    }
    if (sentences.length >= 3) break;
  }
  if (sentences.length >= 2) {
    return sentences.slice(0, 3).join(" ");
  }
  if (sentences.length === 1) {
    const title = results[0]?.title.trim();
    return title
      ? `${title} notes that ${sentences[0]!.charAt(0).toLowerCase()}${sentences[0]!.slice(1)}`
      : sentences[0]!;
  }
  const titles = results
    .map((r) => r.title.trim())
    .filter(Boolean)
    .slice(0, 2);
  if (titles.length) {
    return `Results included ${titles.join(" and ")}.`;
  }
  return "Several web results were found for this search.";
}

function detailedSummaryNeedsRetry(text: string): boolean {
  const t = text.trim();
  if (!t || t.length < 40) return true;
  const lead = t.slice(0, 400).toLowerCase();
  if (
    /^(we need to|so we should|let's|let me|the user asked|write only|output only|plain language|mention key facts|your last answer)/i.test(
      lead
    )
  ) {
    return true;
  }
  if (/\b(summarize what was learned|write 2 to 4|no markdown headings)\b/i.test(lead)) {
    return true;
  }
  return false;
}

function sanitizeSummaryFromThinking(thinking: string): string {
  const sentences = thinking.split(/(?<=[.!?])\s+/);
  const kept: string[] = [];
  for (const sentence of sentences) {
    const t = sentence.trim();
    if (t.length < 28) continue;
    const low = t.toLowerCase();
    if (
      /^(we need to|so we should|let's|let me|the user|write only|output only|no markdown|plain language|mention key|search round|queries:)/i.test(
        low
      )
    ) {
      continue;
    }
    if (/\b(summarize what was learned|invalid because it discussed)\b/i.test(low)) continue;
    kept.push(t);
    if (kept.length >= 4) break;
  }
  return kept.join(" ").trim();
}

function extractSummaryFromOllamaResponse(data: unknown): string {
  const content = ollamaChatAssistantContent(data);
  if (content.trim()) return content.trim();
  if (!data || typeof data !== "object") return "";
  const msg = (data as Record<string, unknown>).message;
  if (msg && typeof msg === "object") {
    const th = (msg as Record<string, unknown>).thinking;
    if (typeof th === "string" && th.trim()) {
      return sanitizeSummaryFromThinking(th.trim());
    }
  }
  return "";
}

function clipDetailedRoundSummary(text: string): string {
  let t = text.trim().replace(/^\uFEFF/, "");
  t = t.replace(/^```(?:markdown|md)?\s*\r?\n/i, "").replace(/\r?\n```\s*$/i, "").trim();
  const sentences = t.match(/[^.!?]+[.!?]+/g);
  if (sentences && sentences.length > 5) {
    return sentences.slice(0, 5).join(" ").trim();
  }
  return t.slice(0, 900).trim();
}

async function postDetailedSummaryChat(
  ollamaBase: string,
  model: string,
  messages: OllamaChatMessage[],
  ctx: DetailedSearchOllamaCtx,
  temperature: number
): Promise<string> {
  const res = await fetch(`${ollamaBase.replace(/\/$/, "")}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      messages,
      options: { temperature, num_predict: 640, num_ctx: ctx.numCtx },
      keep_alive: ctx.keepAlive,
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) return "";
  const data = await res.json();
  return extractSummaryFromOllamaResponse(data);
}

async function summarizeDetailedSearchRound(
  ollamaBase: string,
  model: string,
  userTask: string,
  roundIndex: number,
  queries: string[],
  contextBlock: string,
  batchHits: SearxngResult[],
  ctx: DetailedSearchOllamaCtx
): Promise<string> {
  const ut = userTask.trim().slice(0, 1200);
  const queryList = queries.map((q, i) => `${i + 1}. ${q}`).join("\n");
  const conv = ctx.conversationContext?.trim()
    ? `Conversation context:\n${ctx.conversationContext.trim().slice(-2000)}\n\n---\n\n`
    : "";
  const evidence = contextBlock.slice(0, 6000);

  const passes: Array<{ system: string; user: string; temperature: number }> = [
    {
      system: `You write a short overview of what web search snippets say about the user's question.
Write 3 to 5 complete sentences in plain language. Include specific facts, names, numbers, dates, or comparisons when the snippets provide them.
Start directly with the findings. No task commentary, no "We need to", no headings.`,
      user: `${conv}User question:\n${ut}\n\nQueries used:\n${queryList}\n\nSnippets:\n${evidence}\n\nOverview:`,
      temperature: 0.18,
    },
    {
      system: `Write a short factual overview (3 to 5 sentences) of the evidence below for a reader.
State concrete findings only. No instructions, planning, or meta commentary.`,
      user: `${conv}User question:\n${ut}\n\nSnippets:\n${evidence}\n\nOverview:`,
      temperature: 0.14,
    },
    {
      system: `Using only the evidence below, write 3 to 5 sentences summarizing the main findings for the user's question. Begin with the first fact immediately.`,
      user: `${conv}Question: ${ut}\n\nEvidence:\n${evidence}`,
      temperature: 0.1,
    },
  ];

  try {
    for (const pass of passes) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const text = await postDetailedSummaryChat(
          ollamaBase,
          model,
          [
            { role: "system", content: pass.system },
            { role: "user", content: pass.user },
          ],
          ctx,
          pass.temperature + attempt * 0.05
        );
        if (!text) continue;
        const clipped = clipDetailedRoundSummary(text);
        if (!detailedSummaryNeedsRetry(clipped)) return clipped;
      }
    }
  } catch {
    /* fall through */
  }

  return fallbackSummaryFromSnippets(batchHits);
}

async function assessDetailedSearchCoverage(
  ollamaBase: string,
  model: string,
  userTask: string,
  contextBlock: string,
  roundsCompleted: number,
  ctx: DetailedSearchOllamaCtx
): Promise<CoverageAssessment> {
  const ut = userTask.trim().slice(0, 1200);
  const digestTrim = contextBlock.trim();
  if (
    digestTrim.length < 120 ||
    /returned no usable results|no usable results for this turn/i.test(digestTrim)
  ) {
    return { sufficient: false, followUpQueries: [] };
  }

  const system = `You judge whether collected web snippets are enough to answer the user's question well.
Output ONLY a JSON object (no markdown, no commentary):
{"sufficient": true or false, "followUpQueries": ["...", "..."]}

${SEARCH_QUERY_CONTEXT_RELEVANCE_RULES}

Rules:
- sufficient=true only if the snippets let someone give a specific, evidence-backed answer (facts, comparisons, numbers, dates as needed). Vague or thin coverage = false.
- sufficient=false: followUpQueries must be 2 or 3 short web search strings targeting clear gaps. Genuinely new angles, not trivial rephrases.
- sufficient=true: followUpQueries must be [].

Prefer false when unsure — another focused search is better than a shallow answer.
If the digest lists fewer than about four distinct useful sources, usually answer false unless the question is extremely narrow.`;

  const conv = ctx.conversationContext?.trim()
    ? `Conversation (only use details relevant to the question):\n${ctx.conversationContext.trim().slice(-2800)}\n\n---\n\n`
    : "";
  const user = `${conv}User question:\n${ut}\n\nSearch rounds completed so far: ${roundsCompleted}\n\nSnippet digest:\n${contextBlock.slice(0, 8000)}`;

  const messages: OllamaChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];

  try {
    const res = await fetch(`${ollamaBase.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        messages,
        options: { temperature: 0.1, num_predict: 450, num_ctx: ctx.numCtx },
        keep_alive: ctx.keepAlive,
      }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) return { sufficient: false, followUpQueries: [] };
    const data = await res.json();
    const raw = ollamaChatText(data);
    const parsed = parseCoverageAssessment(raw);
    if (parsed) return parsed;
  } catch {
    /* fall through */
  }
  return { sufficient: false, followUpQueries: [] };
}

async function generateDetailedFollowUpQueries(
  ollamaBase: string,
  model: string,
  userTask: string,
  queriesAlreadyUsed: string[],
  contextDigest: string,
  followUpFromAssessment: string[],
  ctx: DetailedSearchOllamaCtx
): Promise<string[]> {
  const fromAssessment = takeFreshStepQueries(followUpFromAssessment, queriesAlreadyUsed);
  if (fromAssessment.length >= 2) return fromAssessment;

  const ut = userTask.trim().slice(0, 1200);
  const usedBlock =
    queriesAlreadyUsed.length > 0
      ? queriesAlreadyUsed.map((q, i) => `${i + 1}. ${q}`).join("\n")
      : "(none)";
  const system = `You output ONLY a JSON array of 2 or 3 short web search query strings (no markdown).
Earlier queries already ran; partial snippets may exist. Propose NEW queries as if typed into Google: concrete names, places, products, prices, "vs", site names, years — NOT instructions like "Summarize" or "Assess".

${SEARCH_QUERY_CONTEXT_RELEVANCE_RULES}

Rules:
- JSON array only, double-quoted strings.
- 2 or 3 queries.
- No task-style phrasing; keyword-focused only.`;

  const conv = ctx.conversationContext?.trim()
    ? `Conversation (only use what is relevant):\n${ctx.conversationContext.trim().slice(-3500)}\n\n---\n\n`
    : "";
  const messages: OllamaChatMessage[] = [
    { role: "system", content: system },
    {
      role: "user",
      content: `${conv}User question:\n${ut}\n\nQueries already tried:\n${usedBlock}\n\nSnippet digest:\n${contextDigest.slice(0, 7000)}`,
    },
  ];

  try {
    const res = await fetch(`${ollamaBase.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        messages,
        options: { temperature: 0.18, num_predict: 320, num_ctx: ctx.numCtx },
        keep_alive: ctx.keepAlive,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) return fromAssessment;
    const data = await res.json();
    const raw = ollamaChatText(data);
    const parsed = extractJsonStringArray(raw, 3);
    if (parsed?.length) {
      const fresh = takeFreshStepQueries(parsed, queriesAlreadyUsed);
      if (fresh.length) return fresh;
    }
  } catch {
    /* fall through */
  }

  if (fromAssessment.length) return fromAssessment;
  const seed = ut.split(/\r?\n/)[0]?.trim().slice(0, 120) || ut.slice(0, 120);
  return takeFreshStepQueries([seed, `${seed} latest`, `${seed} details`], queriesAlreadyUsed);
}

export async function runDetailedWebSearchForMessage(
  cfg: AppConfig,
  ollamaBase: string,
  model: string,
  userMessage: string,
  conversationMessages: OllamaChatMessage[] | undefined,
  numCtx: number,
  onProgress?: (event: DetailedSearchProgressEvent) => void,
  userSearchResultsAmount?: string | null
): Promise<DetailedWebSearchResult> {
  const keepAlive = ollamaKeepAliveFromAppConfigMinutes(cfg.ollamaModelKeepAliveMinutes);
  const conversationContext = formatMessagesForSearchContext(conversationMessages);
  const ollamaCtx: DetailedSearchOllamaCtx = {
    numCtx,
    keepAlive,
    conversationContext,
  };

  const globalLimit = webSearchResultLimit(
    userSearchResultsAmount ?? cfg.webSearchAmount ?? "normal"
  );
  const perRoundCap = Math.min(10, Math.max(5, globalLimit));

  const rounds: DetailedSearchRound[] = [];
  const allQueries: string[] = [];
  const searchErrors: string[] = [];
  let accumulated: SearxngResult[] = [];

  const emit = (event: DetailedSearchProgressEvent) => {
    onProgress?.(event);
  };

  const emitActivity = (
    phase: DetailedSearchActivityPhase,
    round: number,
    plannedQueries?: string[]
  ) => {
    emit({
      status: "running",
      mode: "detailed",
      rounds: [...rounds],
      activeRound: round,
      queries: [...allQueries],
      activity: {
        phase,
        round,
        ...(plannedQueries?.length ? { plannedQueries } : {}),
      },
    });
  };

  emit({ status: "running", mode: "detailed", rounds: [] });

  let pendingFollowUpQueries: string[] = [];

  for (let roundIdx = 0; roundIdx < DETAILED_WEB_SEARCH_MAX_ROUNDS; roundIdx++) {
    const roundNum = roundIdx + 1;
    let queries: string[];

    if (roundIdx === 0) {
      emitActivity("planning_queries", roundNum);
      queries = await generateWebSearchQueries(
        ollamaBase,
        model,
        userMessage,
        conversationMessages,
        numCtx,
        keepAlive
      );
    } else {
      emitActivity("planning_queries", roundNum, pendingFollowUpQueries);
      const digest = formatWebSearchContextBlock(accumulated);
      queries = await generateDetailedFollowUpQueries(
        ollamaBase,
        model,
        userMessage,
        allQueries,
        digest,
        pendingFollowUpQueries,
        ollamaCtx
      );
    }

    const freshQueries = takeFreshStepQueries(queries, allQueries);
    if (!freshQueries.length) {
      if (rounds.length > 0) {
        const last = rounds[rounds.length - 1]!;
        if (last.decision === "continue") {
          last.decision = "sufficient";
          last.nextQueries = [];
          emit({
            status: "round",
            mode: "detailed",
            rounds: [...rounds],
            activeRound: last.round,
            queries: [...allQueries],
          });
        }
      }
      break;
    }
    allQueries.push(...freshQueries);

    emitActivity("searching", roundNum, freshQueries);

    const { merged: batchHits, errors } = await runSearchesForQueries(cfg, freshQueries, {
      maxMergedResults: perRoundCap,
    });
    if (errors.length) searchErrors.push(...errors);

    accumulated = mergeAccumulatedSearchResults(accumulated, batchHits, DETAILED_MAX_SNIPPETS);
    const roundSources = resultsToSources(batchHits);
    const roundDigest = formatRoundDigest(batchHits);

    emitActivity("summarizing", roundNum, freshQueries);

    const summary = await summarizeDetailedSearchRound(
      ollamaBase,
      model,
      userMessage,
      roundNum,
      freshQueries,
      roundDigest,
      batchHits,
      ollamaCtx
    );

    let decision: DetailedSearchDecision;
    let nextQueries: string[] | undefined;
    const isLastRound = roundNum >= DETAILED_WEB_SEARCH_MAX_ROUNDS;

    if (isLastRound) {
      decision = "max_rounds";
      pendingFollowUpQueries = [];
    } else {
      emitActivity("assessing", roundNum, freshQueries);
      const fullDigest = formatWebSearchContextBlock(accumulated);
      const assessment = await assessDetailedSearchCoverage(
        ollamaBase,
        model,
        userMessage,
        fullDigest,
        roundNum,
        ollamaCtx
      );
      decision = assessment.sufficient ? "sufficient" : "continue";
      pendingFollowUpQueries = assessment.followUpQueries;
      if (decision === "continue" && pendingFollowUpQueries.length) {
        nextQueries = [...pendingFollowUpQueries];
      }
    }

    const roundRecord: DetailedSearchRound = {
      round: roundNum,
      queries: freshQueries,
      sources: roundSources,
      summary,
      decision,
      ...(nextQueries?.length ? { nextQueries } : {}),
    };
    rounds.push(roundRecord);

    emit({
      status: "round",
      mode: "detailed",
      rounds: [...rounds],
      activeRound: roundNum,
      queries: [...allQueries],
    });

    if (decision === "sufficient" || decision === "max_rounds") break;

    if (pendingFollowUpQueries.length) {
      emitActivity("planning_queries", roundNum + 1, pendingFollowUpQueries);
    }
  }

  const siteCount = uniqueHosts(accumulated);
  const contextSystemMessage = formatWebSearchContextBlock(accumulated);
  const result: DetailedWebSearchResult = {
    rounds,
    queries: allQueries,
    siteCount,
    contextSystemMessage,
    ...(searchErrors.length ? { error: searchErrors[0] } : {}),
  };

  emit({
    status: "complete",
    mode: "detailed",
    rounds: [...rounds],
    queries: allQueries,
    siteCount,
    ...(result.error ? { error: result.error } : {}),
  });

  return result;
}
