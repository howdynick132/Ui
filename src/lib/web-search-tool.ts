import type { AppConfig } from "@prisma/client";
import type { OllamaChatMessage, OllamaToolDefinition } from "@/lib/ollama";
import { orderedDisplayCapabilities } from "@/lib/ollama-model-capabilities";
import { hasMarkdownBlockStructure, normalizeModelMarkdown } from "@/lib/model-markdown";

export type WebSearchFrequency = "less" | "normal" | "often";

export function parseWebSearchFrequency(raw: string | null | undefined): WebSearchFrequency {
  if (raw === "less" || raw === "often") return raw;
  return "normal";
}

export const WEB_SEARCH_TOOL: OllamaToolDefinition = {
  type: "function",
  function: {
    name: "web_search",
    description:
      "Search the web for current, factual, or time-sensitive information. Call this when up-to-date facts would improve the answer.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Concise search query describing what to look up",
        },
      },
      required: ["query"],
    },
  },
};

function frequencyGuidance(frequency: WebSearchFrequency): string {
  switch (frequency) {
    case "less":
      return `Search conservatively: only call web_search when the user explicitly asks you to search or look something up online, or when the request very obviously needs real-time information (today's news, live scores, current weather, stock prices, latest releases). Do not search for general knowledge, explanations, coding help, or casual greetings.`;
    case "often":
      return `Search permissively: call web_search whenever you are not fully confident you can answer accurately and completely from built-in knowledge alone. Prefer searching when facts may be outdated, niche, or verification would help — but still skip search for simple greetings and small talk.`;
    default:
      return `Search when balanced judgment says current or up-to-date facts would materially improve the answer (news, prices, weather, recent events, availability, policy changes). Do not search for stable general knowledge, timeless how-to questions, pure reasoning/math, or casual greetings.`;
  }
}

export function buildWebSearchSystemAddendum(opts: {
  frequency: WebSearchFrequency;
  manual: boolean;
}): string {
  const lines = [
    "You have access to a web_search tool for looking up current information on the web.",
    "",
    "When you call web_search:",
    "1. Optionally write one short status sentence (e.g. \"I'll check that now.\") then call web_search immediately.",
    "2. That status sentence is temporary UI only — it is never part of your final answer.",
    "3. After tool results arrive you will get a fresh turn: write only the final answer. Do not repeat the status sentence.",
    "",
    "The tool returns result snippets automatically. Never mention opening links, pages, URLs, or 'first results' — that is handled for you.",
    "Never output JSON, planning steps, fetch/open instructions, or internal decision notes. The search decision is internal only.",
    "",
    opts.manual
      ? "The user enabled web search for this message. You must call web_search after your intro sentence."
      : frequencyGuidance(opts.frequency),
  ];
  return lines.join("\n");
}

export function appendWebSearchAddendumToMessages(
  messages: OllamaChatMessage[],
  addendum: string
): OllamaChatMessage[] {
  const trimmed = addendum.trim();
  if (!trimmed) return messages;
  const copy = [...messages];
  const sysIdx = copy.findIndex((m) => m.role === "system");
  if (sysIdx >= 0) {
    const sys = copy[sysIdx]!;
    copy[sysIdx] = {
      ...sys,
      content: `${sys.content}\n\n${trimmed}`,
    };
    return copy;
  }
  return [{ role: "system", content: trimmed }, ...copy];
}

export function modelSupportsTools(capabilities: string[] | undefined): boolean {
  return orderedDisplayCapabilities(capabilities).includes("tools");
}

export function resolveWebSearchToolEnabled(opts: {
  appCfg: AppConfig;
  manualSearch: boolean;
  autoSearchEligible: boolean;
  modelSupportsTools: boolean;
}): boolean {
  if (!opts.appCfg.webSearchEnabled) return false;
  // Manual/armed search always runs server-side before the model turn.
  if (opts.manualSearch) return false;
  if (opts.autoSearchEligible) return opts.modelSupportsTools;
  return false;
}

export function hasWebSearchToolCall(
  toolCalls: Array<{ function: { name: string } }>
): boolean {
  return toolCalls.some((tc) => tc.function.name === "web_search");
}

export function firstWebSearchToolCall(
  toolCalls: Array<{ function: { name: string; arguments: Record<string, unknown> } }>
): { function: { name: string; arguments: Record<string, unknown> } } | null {
  return toolCalls.find((tc) => tc.function.name === "web_search") ?? null;
}

/** One short user-facing sentence before search when the model calls the tool without content. */
export function introSentenceFromWebSearchTool(
  toolCalls: Array<{ function: { name: string; arguments: Record<string, unknown> } }>,
  userMessage: string
): string {
  const tc = firstWebSearchToolCall(toolCalls);
  const rawQuery = tc?.function.arguments?.query;
  const query = typeof rawQuery === "string" ? rawQuery.trim().replace(/\?+$/, "") : "";
  const user = userMessage.trim();

  if (query && /weather|forecast|temperature/i.test(query + " " + user)) {
    const place =
      query
        .replace(/^(?:current\s+)?(?:weather|temperature)\s+(?:in|for)\s+/i, "")
        .replace(/^current\s+temperature\s+/i, "")
        .replace(/^forecast\s+(?:in|for)\s+/i, "")
        .trim() || query;
    if (place && !/^(?:weather|temperature)$/i.test(place)) {
      return `I'll check the current weather in ${place}.`;
    }
    return "I'll check the current weather.";
  }

  if (query) {
    return `I'll look up ${query} right now.`;
  }

  if (user) {
    const first = user.split(/\r?\n/)[0]?.trim().replace(/\?+$/, "") ?? "";
    if (first.length > 0 && first.length <= 120) {
      return `I'll check ${first} right now.`;
    }
  }

  return "I'll search the web for the latest information.";
}

const INTRO_LIKE_PREFIX =
  /^(i'll|i will|let me|i'm going to|i am going to|i'll look|i'll check|i'll search|i'll find)/i;

export function isIntroLikeSentence(sentence: string): boolean {
  const t = sentence.trim();
  return INTRO_LIKE_PREFIX.test(t) && !isInternalPlanningContent(t);
}

/** True when streamed `content` before a tool call is a status line, not the final answer. */
export function shouldTreatContentAsPreSearchStatus(fullContent: string): boolean {
  const trimmed = fullContent.trim();
  if (!trimmed) return false;
  if (isInternalPlanningContent(trimmed)) return true;
  const { intro } = splitIntroFromPreSearchContent(trimmed);
  return Boolean(intro && (isIntroLikeSentence(intro) || isIntroLikePrefix(intro)));
}

export function isIntroLikePrefix(sentence: string): boolean {
  return INTRO_LIKE_PREFIX.test(sentence.trim());
}

function splitSentences(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  return trimmed.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0);
}

/**
 * Split pre-search assistant `content` into one user-facing intro sentence and planning tail.
 * Reasoning models often append internal steps ("We need…", "Let's open first result") after the intro.
 */
export function splitIntroFromPreSearchContent(text: string): {
  intro: string;
  planning: string;
} {
  const trimmed = text.trim();
  if (!trimmed) return { intro: "", planning: "" };

  if (isInternalPlanningContent(trimmed)) {
    return { intro: "", planning: trimmed };
  }

  const sentences = splitSentences(trimmed);
  if (sentences.length <= 1) {
    if (!/[.!?]$/.test(trimmed) && isIntroLikePrefix(trimmed)) {
      return { intro: trimmed, planning: "" };
    }
    if (isIntroLikeSentence(trimmed)) {
      return { intro: trimmed, planning: "" };
    }
    return { intro: trimmed, planning: "" };
  }

  const introParts: string[] = [];
  const planningParts: string[] = [];
  let foundIntro = false;

  for (const raw of sentences) {
    const s = raw.trim();
    if (!foundIntro && !isInternalPlanningContent(s) && isIntroLikeSentence(s)) {
      introParts.push(s);
      foundIntro = true;
    } else {
      planningParts.push(s);
    }
  }

  if (!foundIntro) {
    const first = sentences[0]!.trim();
    if (!isInternalPlanningContent(first)) {
      return { intro: first, planning: sentences.slice(1).join(" ").trim() };
    }
    return { intro: "", planning: trimmed };
  }

  return {
    intro: introParts.join(" ").trim(),
    planning: planningParts.join(" ").trim(),
  };
}

export function resolveIntroBeforeWebSearch(
  roundContent: string,
  toolCalls: Array<{ function: { name: string; arguments: Record<string, unknown> } }>,
  userMessage: string
): string {
  const trimmed = roundContent.trim();
  if (trimmed) {
    const { intro } = splitIntroFromPreSearchContent(trimmed);
    if (intro) return intro;
  }
  return introSentenceFromWebSearchTool(toolCalls, userMessage);
}

/** True when streamed content looks like internal tool/planning text, not a user-facing answer. */
export function isInternalPlanningContent(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (/web_search\s*\(/i.test(t)) return true;
  if (/now produce (the )?answer\.?/i.test(t)) return true;
  const patterns = [
    /^we need to\b/i,
    /^we need\b/i,
    /^we should\b/i,
    /^must use web_search/i,
    /^let's search/i,
    /^let's open/i,
    /^let us open/i,
    /^better to fetch/i,
    /^we can use\b/i,
    /^use the web_search/i,
    /^open (the )?first\b/i,
    /^open (the )?(link|page|result|url)/i,
    /^let me open\b/i,
    /^i should open\b/i,
    /^navigate to\b/i,
    /^click (on )?the\b/i,
    /^fetch (the )?(page|result|link)/i,
    /^check the first (result|link|page)/i,
    /^look at the first (result|link|page)/i,
  ];
  return patterns.some((p) => p.test(t));
}

/** Drop planning sentences that leaked into user-facing answer text. */
export function stripPlanningSentences(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  if (isInternalPlanningContent(trimmed)) return "";

  if (hasMarkdownBlockStructure(trimmed)) {
    const kept = trimmed
      .split(/\n\n+/)
      .map((p) => p.trim())
      .filter((p) => p && !isInternalPlanningContent(p));
    return kept.join("\n\n").trim();
  }

  const sentences = splitSentences(trimmed);
  if (sentences.length <= 1) return trimmed;
  const kept = sentences.map((s) => s.trim()).filter((s) => s && !isInternalPlanningContent(s));
  return kept.join(" ").trim();
}

/** Remove model / prompt artifacts that should not appear in the user-facing answer. */
export function stripInternalAnswerArtifacts(text: string): string {
  return stripPlanningSentences(normalizeModelMarkdown(text).trim());
}

/** Join intro sentence and follow-up answer with natural spacing. */
export function joinIntroAndAnswer(intro: string, answerPart: string): string {
  const i = intro.trimEnd();
  const a = answerPart.trimStart();
  if (!i) return a;
  if (!a) return i;
  if (a.startsWith(i)) return a;
  const needsSpace = !/\s$/.test(i) && !/^[,.;:!?]/.test(a);
  return needsSpace ? `${i} ${a}` : `${i}${a}`;
}

export function buildWebSearchFollowUpAddendum(): string {
  return [
    "Web search result snippets are now available in the conversation.",
    "Write only the final user-facing answer in clear, natural language.",
    "Do not call web_search again for this user message.",
    "Do not repeat any status sentence from before the search.",
    "Do not analyze snippets aloud, cite parsing steps, or output chain-of-thought — only the answer.",
    "Do not tell the user to open links, pages, or results — summarize the information for them.",
  ].join(" ");
}

/** True when a paragraph looks like snippet analysis / chain-of-thought, not a user answer. */
export function isReasoningChainParagraph(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (/^thought$/i.test(t)) return true;
  if (/^(we have results|let's parse|let's check|let's assume|from the snippets|according to the snippets)/i.test(t)) {
    return true;
  }
  if (
    /^(the user (wants|asked|is asking)|looking at (result|snippet)|wait,|i need to|from the (search )?results|result #\d)/i.test(
      t
    )
  ) {
    return true;
  }
  if (/\bthe user wants to know\b/i.test(t)) return true;
  if (/\bsnippet\s*\d+/i.test(t)) return true;
  if (/\bresult\s*#\d+/i.test(t)) return true;
  if (/\b(accuweather|weather\.com|timeanddate|bbc weather)\b/i.test(t) && /\b(says|shows|mentions|snippet|indicates)/i.test(t)) {
    return true;
  }
  if (/\b(we need|we should|maybe|probably|let's)\b/i.test(t) && t.length > 100) {
    return true;
  }
  if (/\b(snippet|looking at|wait,)\b/i.test(t) && t.length > 80) {
    return true;
  }
  return false;
}

/** Merge pre-search thinking snapshot with post-search reasoning for the thinking SSE field. */
export function mergePreAndPostSearchThinking(preSearch: string, postSearch: string): string {
  const pre = preSearch.trim();
  const post = postSearch.trim();
  if (!post) return pre;
  if (!pre) return post;
  if (post.startsWith(pre)) return post;
  return `${pre}\n\n${post}`;
}

/**
 * Reasoning some models emit in `content` (not `thinking`) during the post-search turn.
 * Returns text that belongs in the post-search thinking panel, not the final answer.
 */
function stripLeadingThoughtLabel(text: string): string {
  return text.trim().replace(/^thought(?:\s*\n+|\s+)/i, "").trim();
}

export function extractPostSearchReasoningFromContent(content: string): string {
  let cleaned = stripLeadingThoughtLabel(content);
  if (!cleaned) return "";

  const answer = extractFinalAnswer(cleaned);
  if (!answer) {
    if (
      isReasoningChainParagraph(cleaned) ||
      isInternalPlanningContent(cleaned) ||
      /\b(the user (wants|asked)|looking at (result|snippet)|result #\d|snippet\s*\d)/i.test(cleaned)
    ) {
      return cleaned;
    }
    const paras = cleaned.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
    if (paras.length > 0 && paras.every((p) => isReasoningChainParagraph(p) || isInternalPlanningContent(p))) {
      return paras.join("\n\n");
    }
    if (paras.length > 1 && !hasSubstantiveAnswerContent(cleaned)) {
      const reasoning = paras.filter((p) => isReasoningChainParagraph(p) || isInternalPlanningContent(p));
      if (reasoning.length) return reasoning.join("\n\n");
    }
    return "";
  }

  const paras = cleaned
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  const reasoningParas = paras.filter(
    (p) =>
      p !== answer &&
      (isReasoningChainParagraph(p) || isInternalPlanningContent(p) || /^thought$/i.test(p))
  );
  return reasoningParas.join("\n\n").trim();
}

/** Remove a pre-search status intro if the model repeated it in the final answer. */
export function stripStatusIntroFromAnswer(text: string, statusIntro?: string): string {
  let t = text.trim();
  const intro = statusIntro?.trim();
  if (intro && t.startsWith(intro)) {
    t = t.slice(intro.length).trimStart();
  }
  const { intro: first, planning } = splitIntroFromPreSearchContent(t);
  if (first && isIntroLikeSentence(first)) {
    return (planning || "").trim();
  }
  return t;
}

/**
 * Extract the user-facing final answer from streamed content.
 * Drops status intros, planning sentences, and reasoning-chain paragraphs.
 */
export function extractFinalAnswer(text: string, statusIntro?: string): string {
  let cleaned = stripLeadingThoughtLabel(
    stripStatusIntroFromAnswer(stripInternalAnswerArtifacts(text), statusIntro)
  );
  if (!cleaned) return "";

  if (hasMarkdownBlockStructure(cleaned)) {
    const kept = cleaned
      .split(/\n\n+/)
      .map((p) => p.trim())
      .filter(
        (p) =>
          p &&
          !isInternalPlanningContent(p) &&
          !isReasoningChainParagraph(p) &&
          !isIntroLikeSentence(p)
      );
    if (kept.length) return kept.join("\n\n").trim();
  }

  const sentences = splitSentences(cleaned);
  if (sentences.length > 1) {
    const kept = sentences
      .map((s) => s.trim())
      .filter(
        (s) =>
          s &&
          !isInternalPlanningContent(s) &&
          !isReasoningChainParagraph(s) &&
          !isIntroLikeSentence(s)
      );
    if (kept.length) return kept.join(" ").trim();
  }

  const paras = cleaned
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 12);
  if (paras.length <= 1) {
    if (
      isReasoningChainParagraph(cleaned) ||
      isIntroLikeSentence(cleaned) ||
      /\b(the user (wants|asked)|looking at result #\d)/i.test(cleaned)
    ) {
      return "";
    }
    return cleaned;
  }
  for (let i = paras.length - 1; i >= 0; i--) {
    const p = paras[i]!;
    if (!isInternalPlanningContent(p) && !isReasoningChainParagraph(p) && !isIntroLikeSentence(p)) {
      return p;
    }
  }
  return "";
}

/** Last user-facing paragraph from thinking when `content` is empty (reasoning models). */
export function extractAnswerFromThinkingStrict(thinking: string): string {
  const t = thinking.trim();
  if (!t) return "";
  const paras = t.split(/\n\n+/).map((p) => p.trim()).filter((p) => p.length >= 16);
  for (let i = paras.length - 1; i >= 0; i--) {
    const p = paras[i]!;
    if (!isInternalPlanningContent(p) && !isReasoningChainParagraph(p) && !isIntroLikeSentence(p)) {
      return p;
    }
  }
  return "";
}

/**
 * Produce the persisted/streamed final answer after the post-search model turn.
 * Status intros and reasoning chains are never included.
 */
export function finalizeWebSearchAnswer(
  roundContent: string,
  roundThinking: string,
  statusIntro?: string
): string {
  let answer = extractFinalAnswer(roundContent, statusIntro);
  if (!answer) {
    answer = extractFinalAnswer(
      extractAnswerFromThinkingStrict(roundThinking),
      statusIntro
    );
  }
  return answer;
}

/** True when streamed answer text is clearly the final response, not a stray token. */
export function hasSubstantiveAnswerContent(body: string): boolean {
  const t = stripInternalAnswerArtifacts(body).trim();
  return t.length >= 32;
}

export function buildWebSearchAnswerFallbackPrompt(): string {
  return [
    "Using the web search results already in this conversation, write the user-facing answer now.",
    "Reply with only the final answer — no status sentence, no tool calls, no snippet analysis or planning.",
  ].join(" ");
}
