/** Articles, pronouns, auxiliaries — stripped for token fallback so labels like "how many results" still match. */
const STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "to",
  "of",
  "in",
  "on",
  "for",
  "is",
  "it",
  "at",
  "as",
  "by",
  "or",
  "from",
  "how",
  "what",
  "which",
  "who",
  "why",
  "can",
  "could",
  "should",
  "would",
  "has",
  "have",
  "had",
  "be",
  "been",
  "being",
  "was",
  "were",
  "are",
  "with",
  "that",
  "this",
  "these",
  "those",
  "than",
  "then",
  "also",
  "just",
  "only",
  "when",
  "where",
  "will",
  "into",
  "if",
  "so",
  "do",
  "does",
  "did",
  "not",
  "no",
  "we",
  "you",
  "they",
  "per",
  "each",
  "all",
  "any",
  "use",
  "uses",
  "used",
  "may",
  "must",
  "its",
  "their",
  "some",
  "such",
]);

/**
 * Match settings sidebar search against indexed page copy (`haystack`):
 * 1. Full query as substring (normalized spaces, case-insensitive).
 * 2. Else every non-stopword token must appear as a substring (so "how many results" → "many" + "results").
 */
export function sectionSearchMatches(haystack: string, query: string): boolean {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return true;
  const h = haystack.toLowerCase();

  if (h.includes(q)) return true;

  const tokens = q.split(" ").filter(Boolean).filter((t) => !STOPWORDS.has(t));
  if (tokens.length === 0) return false;

  return tokens.every((t) => h.includes(t));
}
