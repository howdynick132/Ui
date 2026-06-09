import type { Prisma } from "@prisma/client";
import {
  SMART_SEARCH_DEFAULT_MODEL_NAME,
  type SmartSearchBuckets,
  type SmartSearchRecency,
} from "@/lib/smart-search-shared";

export type { SmartSearchBuckets, SmartSearchRecency } from "@/lib/smart-search-shared";
export { SMART_SEARCH_DEFAULT_MODEL_NAME, SMART_SEARCH_RECENCY } from "@/lib/smart-search-shared";

/** Ollama model for Smart search ranking; override with `SMART_SEARCH_MODEL`. */
export const DEFAULT_SMART_SEARCH_MODEL = SMART_SEARCH_DEFAULT_MODEL_NAME;

export function smartSearchModelName(): string {
  return process.env.SMART_SEARCH_MODEL?.trim() || DEFAULT_SMART_SEARCH_MODEL;
}

const MS_DAY = 86_400_000;

/** Narrowing on `updatedAt` (chat last activity). Omitted = no time filter. */
export function recencyWhere(
  recency: SmartSearchRecency
): Partial<Pick<Prisma.ChatWhereInput, "updatedAt">> {
  const now = Date.now();
  switch (recency) {
    case "week":
      return { updatedAt: { gte: new Date(now - 7 * MS_DAY) } };
    case "month":
      return { updatedAt: { gte: new Date(now - 30 * MS_DAY) } };
    case "year":
      return { updatedAt: { gte: new Date(now - 365 * MS_DAY) } };
    case "year_or_more":
      // Full history: every chat for this user (no updatedAt filter). Was incorrectly "only older than 1y".
      return {};
  }
}

export function depthForRecency(recency: SmartSearchRecency): { maxMsgs: number; maxChars: number } {
  switch (recency) {
    case "week":
      return { maxMsgs: 8, maxChars: 350 };
    case "month":
      return { maxMsgs: 12, maxChars: 420 };
    case "year":
      return { maxMsgs: 16, maxChars: 520 };
    case "year_or_more":
      return { maxMsgs: 18, maxChars: 560 };
  }
}

export const SMART_SEARCH_BATCH_SIZE = 50;

export function trunc(s: string, n: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= n) return t;
  return `${t.slice(0, n)}…`;
}

function parseChatIndex(v: unknown, n: number): number | null {
  if (typeof v === "number" && Number.isFinite(v)) {
    const i = Math.trunc(v);
    if (i >= 1 && i <= n) return i;
    return null;
  }
  if (typeof v === "string" && /^\d+$/.test(v.trim())) {
    const i = parseInt(v.trim(), 10);
    if (i >= 1 && i <= n) return i;
  }
  return null;
}

function sinkIndices(arr: unknown, n: number): number[] {
  if (!Array.isArray(arr)) return [];
  const out: number[] = [];
  for (const x of arr) {
    const i = parseChatIndex(x, n);
    if (i !== null) out.push(i);
  }
  return out;
}

export function mergeIndicesToBuckets(
  orderedIds: string[],
  exact1Based: number[],
  similar1Based: number[]
): Pick<SmartSearchBuckets, "exact" | "similar"> {
  const n = orderedIds.length;
  const seen = new Set<number>();

  const exact: string[] = [];
  for (const oneBased of exact1Based) {
    const j = oneBased - 1;
    if (j < 0 || j >= n || seen.has(j)) continue;
    seen.add(j);
    exact.push(orderedIds[j]);
  }

  const similar: string[] = [];
  for (const oneBased of similar1Based) {
    const j = oneBased - 1;
    if (j < 0 || j >= n || seen.has(j)) continue;
    seen.add(j);
    similar.push(orderedIds[j]);
  }

  return { exact, similar };
}

export function parseIndexBucketsJson(
  raw: string,
  orderedIds: string[]
): Pick<SmartSearchBuckets, "exact" | "similar"> | null {
  const n = orderedIds.length;
  if (n === 0) return { exact: [], similar: [] };

  const slice = raw.trim();
  const start = slice.indexOf("{");
  const end = slice.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(slice.slice(start, end + 1)) as {
      exact?: unknown;
      similar?: unknown;
    };
    const exactIdx = sinkIndices(obj.exact, n);
    const similarIdx = sinkIndices(obj.similar, n);
    return mergeIndicesToBuckets(orderedIds, exactIdx, similarIdx);
  } catch {
    return null;
  }
}

export type ChatBlob = { id: string; title: string; blob: string };

/** Strips generic tokens so keyword fallback does not match half the corpus. */
const SMART_SEARCH_STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "in",
  "on",
  "at",
  "to",
  "for",
  "of",
  "as",
  "is",
  "was",
  "are",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "could",
  "should",
  "may",
  "might",
  "must",
  "shall",
  "can",
  "this",
  "that",
  "these",
  "those",
  "it",
  "its",
  "i",
  "me",
  "my",
  "we",
  "our",
  "you",
  "your",
  "he",
  "him",
  "his",
  "she",
  "her",
  "they",
  "them",
  "their",
  "what",
  "which",
  "who",
  "whom",
  "whose",
  "when",
  "where",
  "why",
  "how",
  "all",
  "each",
  "every",
  "both",
  "few",
  "more",
  "most",
  "other",
  "some",
  "such",
  "no",
  "nor",
  "not",
  "only",
  "own",
  "same",
  "so",
  "than",
  "too",
  "very",
  "just",
  "also",
  "now",
  "here",
  "there",
  "then",
  "once",
  "if",
  "into",
  "through",
  "during",
  "before",
  "after",
  "above",
  "below",
  "between",
  "under",
  "again",
  "further",
  "about",
  "from",
  "with",
  "without",
  "by",
  "any",
  "yours",
  "ours",
  "theirs",
  "chat",
  "chats",
  "conversation",
  "message",
  "messages",
  "user",
  "assistant",
  "said",
  "says",
  "say",
  "tell",
  "told",
  "ask",
  "asked",
  "like",
  "really",
  "thing",
  "things",
  "something",
  "anything",
  "nothing",
  "someone",
  "get",
  "got",
  "make",
  "made",
  "know",
  "knew",
  "think",
  "thought",
  "want",
  "need",
  "going",
  "gonna",
  "wanna",
  "dont",
  "didnt",
  "doesnt",
  "isnt",
  "wasnt",
  "cant",
  "wont",
  "im",
  "ive",
  "ill",
  "id",
  "youre",
  "theyre",
  "please",
  "thanks",
  "thank",
  "hello",
  "hey",
  "hi",
  "yeah",
  "yep",
  "nope",
  "ok",
  "okay",
  "well",
  "still",
  "even",
  "back",
  "way",
  "much",
  "many",
  "essay",
  "essays",
  "language",
  "languages",
  "learn",
  "learning",
  "learned",
  "cool",
  "write",
  "wrote",
  "written",
  "topic",
  "topics",
]);

const TWO_CHAR_QUERY_TOKENS = new Set(["ai"]);

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** True if `token` appears as a whole token (not as a substring inside a longer word). */
export function haystackHasWholeToken(hayLower: string, token: string): boolean {
  const t = token.toLowerCase();
  if (t.length === 0) return false;
  try {
    const esc = escapeRegExp(t);
    return new RegExp(`(?:^|[^a-z0-9])${esc}(?:[^a-z0-9]|$)`, "i").test(hayLower);
  } catch {
    return hayLower.includes(t);
  }
}

function countWholeTokenHits(hayLower: string, tokens: string[]): number {
  let n = 0;
  for (const t of tokens) {
    if (haystackHasWholeToken(hayLower, t)) n += 1;
  }
  return n;
}

/** Minimum number of significant query tokens that must hit for a chat to count as evidence-backed. */
export function minRequiredTokenHitsForQuery(tokenCount: number): number {
  if (tokenCount <= 0) return 999;
  if (tokenCount === 1) return 1;
  if (tokenCount === 2) return 2;
  return Math.max(2, Math.ceil(tokenCount * 0.55));
}

/** Tokens used for keyword scoring and for verifying LLM picks against title+excerpts. */
export function significantQueryTokens(query: string): string[] {
  const raw = query
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 0);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of raw) {
    if (w.length >= 3 && !SMART_SEARCH_STOPWORDS.has(w) && !seen.has(w)) {
      seen.add(w);
      out.push(w);
    }
  }
  for (const w of raw) {
    if (w.length === 2 && TWO_CHAR_QUERY_TOKENS.has(w) && !seen.has(w)) {
      seen.add(w);
      out.push(w);
    }
  }
  return out;
}

function haystackForBlob(c: ChatBlob): string {
  return `${c.title} ${c.blob}`.toLowerCase();
}

/** Drop LLM/keyword picks unless enough whole-token hits match the query (reduces false positives). */
export function filterBucketsByTextEvidence(
  query: string,
  blobs: ChatBlob[],
  exact: string[],
  similar: string[]
): { exact: string[]; similar: string[] } {
  const tokens = significantQueryTokens(query);
  if (tokens.length === 0) return { exact, similar };

  const need = minRequiredTokenHitsForQuery(tokens.length);
  const byId = new Map(blobs.map((b) => [b.id, b]));
  const matches = (id: string): boolean => {
    const b = byId.get(id);
    if (!b) return false;
    const hay = haystackForBlob(b);
    return countWholeTokenHits(hay, tokens) >= need;
  };

  return {
    exact: exact.filter(matches),
    similar: similar.filter(matches),
  };
}

export const SMART_SEARCH_MAX_EXACT_PER_BATCH = 2;
export const SMART_SEARCH_MAX_SIMILAR_PER_BATCH = 5;

export function capBucketSizes(
  exact: string[],
  similar: string[]
): { exact: string[]; similar: string[] } {
  return {
    exact: exact.slice(0, SMART_SEARCH_MAX_EXACT_PER_BATCH),
    similar: similar.slice(0, SMART_SEARCH_MAX_SIMILAR_PER_BATCH),
  };
}

export function keywordBucketsForBatch(
  query: string,
  chats: ChatBlob[]
): Pick<SmartSearchBuckets, "exact" | "similar"> {
  if (chats.length === 0) return { exact: [], similar: [] };

  const tokens = significantQueryTokens(query);
  if (tokens.length === 0) return { exact: [], similar: [] };

  const weight = (t: string) => Math.min(12, t.length + 2);

  const needHits = minRequiredTokenHitsForQuery(tokens.length);
  const scored = chats.map((c) => {
    const hay = haystackForBlob(c);
    let s = 0;
    for (const t of tokens) {
      if (haystackHasWholeToken(hay, t)) s += weight(t);
    }
    return { id: c.id, s };
  });
  scored.sort((a, b) => b.s - a.s);
  const maxS = scored[0]?.s ?? 0;
  if (maxS <= 0) return { exact: [], similar: [] };

  const minSimilar = Math.max(6, maxS * 0.58);
  const minExact = Math.max(8, maxS * 0.92);

  const exact: string[] = [];
  const similar: string[] = [];
  for (const row of scored) {
    if (row.s < minSimilar) break;
    if (row.s >= minExact && exact.length < SMART_SEARCH_MAX_EXACT_PER_BATCH) {
      exact.push(row.id);
    } else {
      similar.push(row.id);
    }
  }

  const ex = new Set(exact);
  let sim = similar.filter((id) => !ex.has(id));
  if (exact.length === 0 && sim.length > 0) {
    const bestId = sim[0]!;
    const bestRow = scored.find((r) => r.id === bestId);
    const bestBlob = chats.find((c) => c.id === bestId);
    const bestHay = bestBlob ? haystackForBlob(bestBlob) : "";
    const bestHits = bestHay ? countWholeTokenHits(bestHay, tokens) : 0;
    if (bestHits >= needHits && (bestRow?.s ?? 0) >= minExact * 0.88) {
      sim = sim.slice(1);
      return capBucketSizes([bestId], sim);
    }
  }
  sim = sim.filter((id) => {
    const b = chats.find((c) => c.id === id);
    if (!b) return false;
    return countWholeTokenHits(haystackForBlob(b), tokens) >= needHits;
  });
  return capBucketSizes(exact, sim);
}

export type ChatRowForSmartSearch = {
  id: string;
  title: string;
  updatedAt: Date;
  model: string;
  messages: { role: string; content: string }[];
};

export function buildCatalogForBatch(
  chatRows: ChatRowForSmartSearch[],
  depth: { maxMsgs: number; maxChars: number }
): { catalog: string; orderedIds: string[]; blobs: ChatBlob[] } {
  const orderedIds = chatRows.map((c) => c.id);
  const blobs: ChatBlob[] = [];
  const catalogLines: string[] = [];

  for (let idx = 0; idx < chatRows.length; idx++) {
    const c = chatRows[idx];
    const num = idx + 1;
    const chronological = [...c.messages].reverse();
    const parts = chronological.map((m) => {
      const role =
        m.role === "assistant" ? "assistant" : m.role === "user" ? "user" : m.role;
      return `${role}: ${trunc(m.content, depth.maxChars)}`;
    });
    const blob = parts.join("\n");
    blobs.push({ id: c.id, title: c.title, blob });
    catalogLines.push(`### ${num}\ntitle: ${trunc(c.title, 200)}\nexcerpts:\n${blob}`);
  }

  return { catalog: catalogLines.join("\n\n"), orderedIds, blobs };
}
