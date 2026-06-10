import type { AppConfig } from "@prisma/client";
import { ollamaInferenceFetch } from "@/lib/ollama-inference-concurrency";
import type { OllamaChatMessage } from "@/lib/ollama";
import type { DeepResearchPlanItem } from "@/lib/deep-research-types";
import { SEARCH_QUERY_CONTEXT_RELEVANCE_RULES } from "@/lib/search-query-conversation-context";

/**
 * Extract text from an Ollama non-streaming `/api/chat` response.
 * Reasoning models often put the real answer in `message.thinking` and leave
 * `message.content` empty — this checks both (and the top-level `response`
 * field used by `/api/generate`).  Unlike `extractOllamaCompletionText` in
 * ollama.ts this returns the **full text**, not a single short line.
 */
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
  const topThink = typeof o.thinking === "string" ? o.thinking.trim() : "";
  if (topThink) return topThink;
  return "";
}

/** Prefer assistant `content` so reasoning-model chain-of-thought stays out of research memos. */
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

/** Drop preamble / fences; keep from ### Key points onward when present. */
function clipFindingToStructuredMemo(text: string): string {
  let t = text.trim().replace(/^\uFEFF/, "");
  if (!t) return t;
  t = t.replace(/^```(?:markdown|md)?\s*\r?\n/i, "").replace(/\r?\n```\s*$/i, "").trim();
  const idx = t.search(/#{2,3}\s*key\s*points\b/i);
  if (idx < 0) return t;
  return t.slice(idx).trim();
}
import {
  searxngLanguageFromConfig,
  searxngSearch,
  webSearchResultLimit,
  type SearxngResult,
} from "@/lib/searxng-client";
import { resolveReachableSearxngBaseUrl } from "@/lib/searxng-resolve";

export type DeepResearchStepResult = {
  title: string;
  queries: string[];
  finding: string;
  searchError?: string;
};

/** Passed into deep-research Ollama calls for consistent `num_ctx` with the main chat. */
export type DeepResearchOllamaCtx = {
  numCtx: number;
  keepAlive: string;
  conversationContext?: string;
};

/** Max search rounds per plan step (initial + follow-ups). */
export const DEEP_RESEARCH_MAX_STEP_ROUNDS = 6;
/** Max distinct result rows kept per step across all rounds. */
export const DEEP_RESEARCH_MAX_SNIPPETS_PER_STEP = 28;

export type StepCoverageAssessment = {
  sufficient: boolean;
  followUpQueries: string[];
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

/** Merge new search hits into an accumulated per-step corpus (dedupe by URL, cap size). */
export function mergeAccumulatedSearchResults(
  existing: SearxngResult[],
  batch: SearxngResult[],
  maxTotal: number
): SearxngResult[] {
  return mergeByUrl([...existing, ...batch], maxTotal);
}

function normalizeQueryKey(q: string): string {
  return q.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Prefer queries not already used in this step (dedupe by normalized text). */
export function takeFreshStepQueries(candidate: string[], used: string[]): string[] {
  const usedSet = new Set(used.map(normalizeQueryKey));
  const out: string[] = [];
  for (const q of candidate) {
    const t = q.trim();
    if (!t) continue;
    const k = normalizeQueryKey(t);
    if (usedSet.has(k)) continue;
    usedSet.add(k);
    out.push(t);
    if (out.length >= 3) break;
  }
  return out;
}

function dedupeQueryStrings(queries: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const q of queries) {
    const t = q.trim();
    if (t.length < 3) continue;
    const k = normalizeQueryKey(t);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

function scrubResearchInstructionVerbs(s: string): string {
  return s
    .replace(
      /^(summarize|compare|assess|evaluat(e|ing)|determin(e|ing)|identif(y|ying)|survey|analy[sz]e|research|investigate|outline|describe|list|explain|find\s+out|establish\s+whether)\s+/gi,
      ""
    )
    .replace(/^the\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** True if the string reads like a plan bullet / task, not a web search. */
export function isInstructionLikeQuery(q: string): boolean {
  const t = q.trim().toLowerCase();
  if (t.length < 4) return true;
  if (
    /^(summarize|compare|assess|evaluat(e|ing)|determin(e|ing)|identif(y|ying)|survey|analy[sz]e|research\s+the|investigate|outline|describe|list|explain|find\s+out|establish\s+whether)\b/.test(
      t
    )
  ) {
    return true;
  }
  if (
    /^(scope the question|gather current sources|compare options|integrate evidence|research step|current research step)\b/.test(
      t
    )
  ) {
    return true;
  }
  if (/\b(you should|your task is|the goal is|this step will|review the plan)\b/.test(t)) return true;
  return false;
}

/**
 * When the model fails or emits task-like strings, build Google-style queries from the user ask + step.
 */
function userTaskLooksPersonOrBio(ut: string): boolean {
  return /\bwho is\b|who's\b|player\b|athlete\b|coach\b|roster\b|high school|born\b|biography/i.test(
    ut
  );
}

function userTaskLooksHardwareShopping(ut: string): boolean {
  return /\$\s*[\d,]+|\bgpu\b|\bcpu\b|\bmotherboard\b|\bddr\d\b|\bpsu\b|\bpc build\b|gaming pc/i.test(
    ut
  );
}

export function keywordFallbackQueries(userTask: string, step: DeepResearchPlanItem): string[] {
  const ut = userTask.trim().slice(0, 400);
  const title = scrubResearchInstructionVerbs(step.title).slice(0, 95);
  const firstDetail = scrubResearchInstructionVerbs(
    step.detail.split(/\r?\n/).find((l) => l.trim()) ?? ""
  ).slice(0, 85);
  const year = new Date().getFullYear();
  const dollars = ut.match(/\$\s*[\d,]+/g) ?? [];
  const money = dollars.slice(0, 2).join(" ");
  const topicSeed = ut.slice(0, 72).replace(/\s+/g, " ").trim();

  const q1 = [title, money].filter(Boolean).join(" ").trim() || title || topicSeed;
  let q2: string;
  let q3: string;

  if (userTaskLooksHardwareShopping(ut)) {
    q2 =
      firstDetail.length > 14
        ? `${firstDetail} ${year} review`
        : `${title.split(/\s+/).slice(0, 10).join(" ")} reddit ${year}`;
    q3 = `${title.split(/\s+/).slice(0, 8).join(" ")} vs alternatives benchmark`;
  } else if (userTaskLooksPersonOrBio(ut)) {
    q2 =
      firstDetail.length > 14
        ? `${topicSeed} ${firstDetail.slice(0, 50)}`
        : `${topicSeed} news ${year}`;
    q3 = `${title.split(/\s+/).slice(0, 9).join(" ")} elite prospects OR maxpreps OR official`;
  } else {
    q2 =
      firstDetail.length > 14
        ? `${topicSeed} ${firstDetail.slice(0, 55)}`
        : `${topicSeed} explained ${year}`;
    q3 = `${title.split(/\s+/).slice(0, 9).join(" ")} site:gov OR wikipedia`;
  }

  const raw = dedupeQueryStrings([q1, q2, q3].map((q) => q.replace(/\s+/g, " ").trim())).filter(
    (q) => q.length > 8
  );

  if (raw.length >= 2) return raw.slice(0, 3);
  if (raw.length === 1) {
    const pad = userTaskLooksHardwareShopping(ut)
      ? [`${raw[0]} price`, `${topicSeed} hardware`]
      : [`${raw[0]} ${year}`, `${topicSeed} facts`];
    return dedupeQueryStrings([raw[0]!, ...pad]).slice(0, 3);
  }
  return dedupeQueryStrings([
    `${topicSeed} ${year}`,
    `${title.slice(0, 60)} overview`,
    topicSeed.length > 12 ? `${topicSeed} sources` : `${year} ${title.slice(0, 40)}`,
  ]).slice(0, 3);
}

/** Drop task-like queries and ensure 2–3 search-shaped strings. */
export function finalizeStepQueries(
  raw: string[],
  userTask: string,
  step: DeepResearchPlanItem
): string[] {
  const trimmed = dedupeQueryStrings(raw.map((q) => q.trim()).filter((q) => q.length > 2));
  const good = trimmed.filter((q) => !isInstructionLikeQuery(q));
  const fb = keywordFallbackQueries(userTask, step);

  if (good.length >= 2) return good.slice(0, 3);
  if (good.length === 1) {
    const merged = dedupeQueryStrings([good[0]!, ...fb]);
    return merged.length >= 2 ? merged.slice(0, 3) : fb;
  }
  return fb.length >= 2 ? fb : keywordFallbackQueries(`${userTask} ${step.title}`, step);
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

/**
 * 2–3 distinct search queries for one plan step.
 * @param conversationContext Optional formatted transcript (same shape as web search); use only details relevant to the step.
 */
export async function generateDeepResearchStepQueries(
  ollamaBase: string,
  model: string,
  userTask: string,
  step: DeepResearchPlanItem,
  ctx: DeepResearchOllamaCtx
): Promise<string[]> {
  const ut = userTask.trim().slice(0, 2000);
  const st = step.title.trim().slice(0, 200);
  const det = step.detail.trim().slice(0, 800);
  const stepBlock = det ? `${st}\n${det}` : st;
  const conv = ctx.conversationContext?.trim()
    ? `${ctx.conversationContext.trim()}\n\n---\n\n`
    : "";
  const system = `You output ONLY a JSON array of 2 or 3 short web search query strings (no markdown, no explanation).

These strings are typed into a real search engine. Each MUST look like web search keywords — NOT plan instructions, NOT the step title alone.

${SEARCH_QUERY_CONTEXT_RELEVANCE_RULES}

BAD (never output): "Gather current sources", "Scope the question", "Summarize GPU choices under $400", "Assess coverage", "Mateo Lowney step 2".
GOOD (examples by domain):
- PC parts: "Ryzen 5 5600 vs 12400 budget", "B550 DDR4 32GB kit price 2025"
- Person / athlete: "Jane Doe Springfield IL softball roster", "John Smith Acme Corp LinkedIn news"
- Place: "Monmouth County NJ hockey youth programs history", "Rumson Fair Haven high school ice hockey"
- General topic: "carbon tariff EU 2025 steel imports Reuters"

Rules:
- JSON array only, double-quoted strings.
- 2 or 3 distinct queries.
- Re-use concrete nouns from BOTH the overall request and the step (names, places, products).
- No sentence-leading verbs: Summarize, Compare, Assess, Identify, Evaluate, Determine, Survey, Analyze, Research, List, Describe, Explain.
- Prefer keyword queries a human would type into Google, not internal task labels.`;

  const messages: OllamaChatMessage[] = [
    { role: "system", content: system },
    {
      role: "user",
      content: `${conv}Overall request focus (active research goal; latest user turn is usually decisive):\n${ut}\n\nCurrent research step:\n${stepBlock}`,
    },
  ];

  try {
    const res = await ollamaInferenceFetch(`${ollamaBase.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        messages,
        options: { temperature: 0.12, num_predict: 380, num_ctx: ctx.numCtx },
        keep_alive: ctx.keepAlive,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      return keywordFallbackQueries(ut, step);
    }
    const data = await res.json();
    const raw = ollamaChatText(data);
    const parsed = extractJsonStringArray(raw, 3);
    if (parsed?.length) {
      const uniq: string[] = [];
      const lower = new Set<string>();
      for (const q of parsed) {
        const k = q.toLowerCase().replace(/\s+/g, " ");
        if (lower.has(k)) continue;
        lower.add(k);
        uniq.push(q);
        if (uniq.length >= 3) break;
      }
      if (uniq.length >= 2) return finalizeStepQueries(uniq, ut, step);
      if (uniq.length === 1) return finalizeStepQueries([uniq[0]!], ut, step);
    }
  } catch {
    /* fall through */
  }

  return keywordFallbackQueries(ut, step);
}

function stepSummaryLine(step: DeepResearchPlanItem): string {
  const d = step.detail.trim();
  return d ? `${step.title.trim()}\n${d.slice(0, 600)}` : step.title.trim();
}

function parseCoverageAssessment(text: string): StepCoverageAssessment | null {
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

/**
 * After one or more search batches for a step, decide whether to keep exploring or summarize.
 */
export async function assessDeepResearchStepCoverage(
  ollamaBase: string,
  model: string,
  userTask: string,
  step: DeepResearchPlanItem,
  contextBlock: string,
  roundsCompleted: number,
  ctx: DeepResearchOllamaCtx
): Promise<StepCoverageAssessment> {
  const ut = userTask.trim().slice(0, 1200);
  const digestTrim = contextBlock.trim();
  if (
    digestTrim.length < 120 ||
    /returned no usable results|no usable results for this turn/i.test(digestTrim)
  ) {
    return { sufficient: false, followUpQueries: [] };
  }

  const system = `You judge whether collected web snippets are enough to answer ONE research sub-problem well before moving to the next plan step.
Output ONLY a JSON object (no markdown, no commentary):
{"sufficient": true or false, "followUpQueries": ["...", "..."]}

${SEARCH_QUERY_CONTEXT_RELEVANCE_RULES}

Rules:
- sufficient=true only if the snippets let someone state specific, evidence-backed conclusions for this step (facts, comparisons, tradeoffs as applicable). Vague, off-topic, or thin coverage = false.
- sufficient=false: followUpQueries must be 2 or 3 short web search strings targeting clear gaps (missing comparisons, numbers, dates, alternatives, or reliability checks). Genuinely new angles, not trivial rephrases.
- sufficient=true: followUpQueries must be [].

Prefer false when unsure — another focused search is better than a shallow step.
If the digest lists fewer than about four distinct useful sources, usually answer false unless the step is extremely narrow.`;

  const conv = ctx.conversationContext?.trim()
    ? `Conversation (only use details relevant to this step):\n${ctx.conversationContext.trim().slice(-2800)}\n\n---\n\n`
    : "";
  const user = `${conv}User request:\n${ut}\n\nResearch step:\n${stepSummaryLine(step)}\n\nSearch rounds completed for this step so far: ${roundsCompleted}\n\nSnippet digest:\n${contextBlock.slice(0, 8000)}`;

  const messages: OllamaChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];

  try {
    const res = await ollamaInferenceFetch(`${ollamaBase.replace(/\/$/, "")}/api/chat`, {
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
    if (!res.ok) {
      return { sufficient: false, followUpQueries: [] };
    }
    const data = await res.json();
    const raw = ollamaChatText(data);
    const parsed = parseCoverageAssessment(raw);
    if (parsed) return parsed;
  } catch {
    /* fall through */
  }
  return { sufficient: false, followUpQueries: [] };
}

/** When follow-up queries from coverage assessment are empty or stale, ask the model for new angles. */
export async function generateDeepResearchRefinementQueries(
  ollamaBase: string,
  model: string,
  userTask: string,
  step: DeepResearchPlanItem,
  queriesAlreadyUsed: string[],
  contextDigest: string,
  ctx: DeepResearchOllamaCtx
): Promise<string[]> {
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
    ? `Conversation (only use what is relevant to this research step):\n${ctx.conversationContext.trim().slice(-3500)}\n\n---\n\n`
    : "";
  const messages: OllamaChatMessage[] = [
    { role: "system", content: system },
    {
      role: "user",
      content: `${conv}User request:\n${ut}\n\nResearch step:\n${stepSummaryLine(step)}\n\nQueries already tried:\n${usedBlock}\n\nSnippet digest:\n${contextDigest.slice(0, 7000)}`,
    },
  ];

  try {
    const res = await ollamaInferenceFetch(`${ollamaBase.replace(/\/$/, "")}/api/chat`, {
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
    if (!res.ok) {
      return [];
    }
    const data = await res.json();
    const raw = ollamaChatText(data);
    const parsed = extractJsonStringArray(raw, 3);
    if (parsed?.length) {
      const finalized = finalizeStepQueries(parsed, ut, step);
      const fresh = takeFreshStepQueries(finalized, queriesAlreadyUsed);
      if (fresh.length >= 2) return fresh;
      if (fresh.length === 1) {
        const pad = takeFreshStepQueries(keywordFallbackQueries(ut, step), [
          ...queriesAlreadyUsed,
          fresh[0]!,
        ]);
        return finalizeStepQueries([fresh[0]!, ...pad], ut, step);
      }
    }
  } catch {
    /* fall through */
  }
  return [];
}

export async function runSearchesForQueries(
  cfg: AppConfig,
  queries: string[],
  options?: { maxMergedResults?: number }
): Promise<{ merged: SearxngResult[]; errors: string[] }> {
  const baseUrl = await resolveReachableSearxngBaseUrl(cfg);
  const globalLimit = webSearchResultLimit(cfg.webSearchAmount ?? "normal");
  const perStepCap =
    options?.maxMergedResults ?? Math.min(8, Math.max(5, globalLimit));
  const language = searxngLanguageFromConfig(
    cfg.webSearchRegionMode ?? "auto",
    cfg.webSearchRegion
  );
  const safesearch = Math.min(2, Math.max(0, cfg.webSearchSafeSearch ?? 1));

  const all: SearxngResult[] = [];
  const errors: string[] = [];
  const perQuery = Math.max(2, Math.ceil(perStepCap / Math.max(1, queries.length)));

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
    all.push(...part.results);
    if (part.error) errors.push(part.error);
  }

  const merged = mergeByUrl(all, perStepCap);
  return { merged, errors };
}

/** True when the model gave up with little content despite having sources to work from. */
export function isWeakStepFinding(text: string): boolean {
  const t = text.trim();
  if (t.length < 90) return true;
  const low = t.toLowerCase();
  if (
    /nothing specific|nothing was extracted|could not extract|no specific|unable to (find|extract)|sources (were|are) thin|snippet(s)? (were|are) (thin|empty)|no usable snippets?|searxng|summarizer (produced no text|returned empty)/i.test(
      low
    )
  ) {
    return true;
  }
  return false;
}

function contextLooksSubstantive(contextBlock: string): boolean {
  const t = contextBlock.trim();
  if (t.length < 400) return false;
  if (/no usable results|returned no usable results/i.test(t)) return false;
  return true;
}

/** Exported for execute loop: skip summarizer optimism when there is no real corpus. */
export function hasSubstantiveSearchContext(contextBlock: string): boolean {
  return contextLooksSubstantive(contextBlock);
}

/** True when the model ignored the required ### Key points structure (preamble blobs, etc.). */
export function stepFindingNeedsFormatRetry(text: string): boolean {
  const t = text.trim();
  if (t.length < 80) return false;
  if (
    /web search returned no usable|no summary could be generated|summary failed|empty output|continuing with other steps|check that searxng/i.test(
      t
    )
  ) {
    return false;
  }

  const firstLine = (t.split(/\r?\n/)[0] ?? "").trim();
  if (!/^#{2,3}\s*key\s*points\b/i.test(firstLine)) {
    const idx = t.search(/#{2,3}\s*key\s*points\b/i);
    if (idx === -1) return true;
    if (idx > 0) return true;
  }

  const after = t.replace(/^#{2,3}\s*key\s*points\b[^\n\r]*[\n\r]+/i, "");
  const lines = after.split(/\r?\n/).map((l) => l.trim());
  const first = lines.find((l) => l.length > 0) ?? "";
  if (/^[-*]\s/.test(first)) return false;
  if (/^#{2,3}\s/i.test(first)) return false;
  if (/^\*\*[^*]+\*\*:?\s*$/.test(first)) return false;
  return t.length > 160;
}

/** Model echoed system/user instructions instead of writing the memo. */
export function stepFindingHasInstructionLeak(text: string): boolean {
  const low = text.trim().toLowerCase();
  return (
    /\bwe need to (produce|write|synthesize|create)\b|\bwe need to\b.*\bkey points\b|\bwe have (many )?snippets\b|\blet's identify\b|\bthe user wants research\b|\bproduce markdown only\b|\byour first line of output must be\b|\brewrite into the required markdown\b|\bsnippets are real web results\b|\bmarkdown only \(no outer code fences\)\b|\boutput format \(markdown\b|\bno chain-of-thought\b|\bdo not paste long quotes\b|\bthe evidence block\b|\bconcrete facts from evidence\b|\bfirst non-empty line after\b|\bline 1:\s*###\s*key\s*points\b|\bresearch memo:\b|\bchain-of-thought\b|\bdo not copy meta\b/.test(
      low.slice(0, 8000)
    ) ||
    /\bwe need to synthesize\b|\bnever quote.*instructions\b/.test(low.slice(8000, 16_000))
  );
}

/** Raw per-source dumps ("From 1: …") instead of synthesized bullets. */
function stepFindingHasEnumeratedSourceDump(text: string): boolean {
  const t = text.trim();
  const idx = t.search(/#{2,3}\s*key\s*points\b/i);
  const body = idx >= 0 ? t.slice(idx) : t;
  const matches = body.match(/^from\s+\d+\s*:/gim);
  return (matches?.length ?? 0) >= 2;
}

/** Paragraph wall under Key points instead of real bullets. */
function stepFindingHasTooFewBullets(text: string): boolean {
  const t = text.trim();
  if (t.length < 500) return false;
  const stripped = t.replace(/^#{2,3}\s*key\s*points\b[^\n\r]*[\n\r]+/i, "");
  const lines = stripped.split(/\r?\n/).slice(0, 40).map((l) => l.trim());
  const bullets = lines.filter((l) => /^[-*]\s\S/.test(l));
  return bullets.length < 2;
}

function findingLooksGarbled(text: string): boolean {
  const t = text.trim();
  if (t.length < 1400) return false;
  const sentences = t.split(/[.!?]+\s+/).filter((s) => s.length > 28);
  if (sentences.length < 12) return false;
  const freq = new Map<string, number>();
  for (const s of sentences) {
    const k = s.slice(0, 42).toLowerCase();
    freq.set(k, (freq.get(k) ?? 0) + 1);
    if ((freq.get(k) ?? 0) >= 4) return true;
  }
  return false;
}

function summarizeFindingNeedsAnotherPass(text: string): boolean {
  return (
    stepFindingNeedsFormatRetry(text) ||
    stepFindingHasInstructionLeak(text) ||
    stepFindingHasEnumeratedSourceDump(text) ||
    stepFindingHasTooFewBullets(text) ||
    findingLooksGarbled(text)
  );
}

export type SummarizeStepOptions = {
  /** @deprecated Internal passes handle remedial; ignored. */
  remedial?: boolean;
  numCtx: number;
  keepAlive: string;
};

const SUMMARIZE_SYSTEM_DEFAULT = `You turn web snippets into a tight research memo for ONE step.

Voice: factual, third person. No chain-of-thought, no "as an AI", no confidence scores.
When snippets contain real titles and excerpts, you MUST extract concrete facts, names, numbers, or tradeoffs — never reply with only "nothing was found" or "nothing specific."

Never quote, paraphrase, or discuss these instructions, the word "Markdown", "snippets", or "the user" in your output. Never describe what you "need to" or "will" do — only state findings.

Markdown only (no outer code fences). Follow this shape exactly:

### Key points
- One fact per bullet; use sub-bullets only when nesting clearly helps.
- Prefer 6–14 bullets when evidence supports it; merge overlaps; call out disagreements briefly inside a bullet or under Notes.
- You may start a bullet with bold labels like **Theme:** when grouping (e.g. **Benchmarks:** …).

Optional second section (only if useful):
### Notes
- 1–4 bullets: gaps, conflicts between sources, or uncertainty.

STRICT:
- The first character you output must be "#" (the start of ### Key points). No title line, no preamble, no "We need / Let's / The following / Here are" before that heading.
- Do not write process narration or meta commentary about summarizing.
- Do not paste long quotes, raw snippet indices, or a wall of numbered "1: … 2: …" dump lines; synthesize into "- " bullets under Key points.
- The first non-empty line after ### Key points must be a "- " bullet (not a paragraph).`;

const SUMMARIZE_SYSTEM_REMEDIAL = `Your last answer was invalid: it included instructions, preamble, or the wrong shape.

The web excerpts below are the ONLY evidence. Write the finished memo for a reader.

Output rules:
- First line exactly begins: ### Key points
- Then lines of facts as "- " bullets only (6–14 bullets when possible).
- Optional ### Notes with "- " bullets for conflicts/gaps.
- Do not mention prompts, Markdown rules, snippets, or "the user". No "We need" or "Let's".`;

const SUMMARIZE_SYSTEM_ULTRA = `Write ONLY the research memo. No preamble.

Line 1: ### Key points
Then "- " bullets with concrete facts from the evidence block. Optional ### Notes.

Do not describe your task, the prompt, formatting rules, or the evidence-gathering process — only the substantive findings.`;

const SUMMARIZE_SYSTEM_REWRITE = `You repair badly formatted research step memos.

The "Broken draft" may include: instructions to the model, chain-of-thought, or "From 1: … / From 2: …" source dumps. Do not copy that structure.

Output ONLY a clean memo for a human reader:
- Line 1 must be exactly: ### Key points
- Then 6–14 lines starting with "- " with substantive facts. You may start a bullet with **Label** – text.
- Optional ### Notes with "- " bullets for gaps or conflicting sources.
- No text before ### Key points. No "We need", "Let's", "From N:", snippet indices, or discussion of prompts.`;

async function runSummarizePass(
  ollamaBase: string,
  model: string,
  messages: OllamaChatMessage[],
  mode: "default" | "remedial" | "ultra" | "rewrite",
  numCtx: number,
  keepAlive: string
): Promise<string> {
  const MAX_EMPTY = mode === "default" ? 3 : 2;
  const totalAttempts = 1 + MAX_EMPTY;
  const numPredict =
    mode === "default" ? 1024 : mode === "remedial" ? 1150 : mode === "rewrite" ? 1400 : 960;

  for (let attempt = 0; attempt < totalAttempts; attempt++) {
    const res = await ollamaInferenceFetch(`${ollamaBase.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        messages,
        options: {
          temperature:
            mode === "rewrite"
              ? 0.07
              : mode === "ultra"
                ? 0.12
                : mode === "remedial"
                  ? 0.14
                  : attempt === 0
                    ? 0.18
                    : 0.22 + attempt * 0.05,
          num_predict: numPredict,
          num_ctx: numCtx,
        },
        keep_alive: keepAlive,
      }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      return "";
    }
    const data = await res.json();
    let raw = ollamaChatAssistantContent(data);
    if (!raw) raw = ollamaChatText(data);
    const t = raw ? clipFindingToStructuredMemo(raw) : "";
    if (t) return t;
  }
  return "";
}

async function rewriteMalformedStepFinding(
  ollamaBase: string,
  model: string,
  stepLine: string,
  badDraft: string,
  numCtx: number,
  keepAlive: string
): Promise<string> {
  const messages: OllamaChatMessage[] = [
    { role: "system", content: SUMMARIZE_SYSTEM_REWRITE },
    {
      role: "user",
      content: `Research step focus:\n${stepLine}\n\nBroken draft (replace entirely):\n${badDraft.slice(0, 14_000)}`,
    },
  ];
  return runSummarizePass(ollamaBase, model, messages, "rewrite", numCtx, keepAlive);
}

export async function summarizeStepFinding(
  ollamaBase: string,
  model: string,
  step: DeepResearchPlanItem,
  contextBlock: string,
  options: SummarizeStepOptions
): Promise<string> {
  const numCtx = options.numCtx;
  const keepAlive = options.keepAlive;
  const substantive = contextLooksSubstantive(contextBlock);
  if (!substantive) {
    return "Web search returned no usable snippets for this step. Check that SearxNG is running, engines are enabled, and that queries are not blocked.";
  }

  const snippetBlock = contextBlock.slice(0, 12_000);
  const stepLine = stepSummaryLine(step);

  const modes: Array<"default" | "remedial" | "ultra"> = ["default", "remedial", "ultra"];

  try {
    let lastNonEmpty = "";

    for (const mode of modes) {
      const system =
        mode === "ultra"
          ? SUMMARIZE_SYSTEM_ULTRA
          : mode === "remedial"
            ? SUMMARIZE_SYSTEM_REMEDIAL
            : SUMMARIZE_SYSTEM_DEFAULT;
      const userContent =
        mode === "ultra"
          ? `${stepLine}\n\nEvidence:\n${snippetBlock}`
          : mode === "remedial"
            ? `${stepLine}\n\nEvidence:\n${snippetBlock}\n\nProduce ONLY the memo: ### Key points then bullets.`
            : `Step:\n${stepLine}\n\nSnippets:\n${snippetBlock}\n\nWrite the memo only. First line: ### Key points`;

      const messages: OllamaChatMessage[] = [
        { role: "system", content: system },
        { role: "user", content: userContent },
      ];

      const t = await runSummarizePass(ollamaBase, model, messages, mode, numCtx, keepAlive);
      if (t) lastNonEmpty = t;

      if (t && !summarizeFindingNeedsAnotherPass(t)) {
        return t;
      }
    }

    if (lastNonEmpty) {
      let out = clipFindingToStructuredMemo(lastNonEmpty);
      if (!summarizeFindingNeedsAnotherPass(out)) return out;

      const rewritten = await rewriteMalformedStepFinding(ollamaBase, model, stepLine, out, numCtx, keepAlive);
      if (rewritten) {
        out = clipFindingToStructuredMemo(rewritten);
        if (!summarizeFindingNeedsAnotherPass(out)) return out;
      }

      return `### Key points\n- This step could not be formatted reliably; the queries listed above were run, and the final answer still combines all steps.`;
    }
    return "The summarizer returned empty output despite web snippets; downstream synthesis may still use other steps.";
  } catch {
    return "Summary failed for this step; continuing.";
  }
}

export function formatDeepResearchSynthesisContext(
  userTask: string,
  stepResults: { title: string; finding: string }[]
): string {
  const lines: string[] = [
    "The user asked for a researched answer. Use the findings below.",
    "",
    "Formatting requirements for your reply to the user:",
    "- Write in Markdown (no outer code fence).",
    "- Use `##` for each major section (e.g. mirror the research steps or group by theme).",
    "- Under each section use bullet lists for concrete facts (names, numbers, tradeoffs); use short paragraphs only where bullets are not enough.",
    "- Each step memo below should already start with `### Key points`; mirror that discipline — headings + bullets, not narrative blobs or meta commentary.",
    "- Avoid one unstructured wall of text — match the clarity of a structured research brief.",
    "- Never paste instruction text, draft memos to yourself, or \"From N: …\" source dumps; write a polished answer only.",
    "If sources were thin overall, add a brief `## Limitations` section. Do not invent citations.",
    "",
    "User request:",
    userTask.trim(),
    "",
    "Research findings by step:",
  ];
  for (let i = 0; i < stepResults.length; i++) {
    const r = stepResults[i]!;
    lines.push("");
    lines.push(`${i + 1}. ${r.title}`);
    lines.push(r.finding);
  }
  return lines.join("\n");
}

/** Fewer than 4 distinct hits — keep iterating; do not treat the step as adequately covered. */
export function isThinSearchEvidence(results: SearxngResult[]): boolean {
  return results.length < 4;
}

export function isWeakSearchResults(results: SearxngResult[]): boolean {
  return results.length < 2;
}
