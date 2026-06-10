import { ollamaInferenceFetch } from "@/lib/ollama-inference-concurrency";
import type { OllamaChatMessage } from "@/lib/ollama";
import type { DeepResearchPlanItem } from "@/lib/deep-research-types";
import {
  formatMessagesForSearchContext,
  SEARCH_QUERY_CONTEXT_RELEVANCE_RULES,
} from "@/lib/search-query-conversation-context";

/** Full text from a non-streaming Ollama response (handles reasoning models). */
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

const MIN_STEPS = 3;
const MAX_STEPS = 5;
const MAX_TITLE_LEN = 120;
const MAX_DETAIL_LEN = 900;
const MAX_PLAN_TITLE_LEN = 100;

export type GeneratedDeepResearchPlan = {
  planTitle: string;
  items: DeepResearchPlanItem[];
};

function clamp(s: string, max: number): string {
  const t = s.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

/** Strip ```json … ``` wrappers the model sometimes adds despite instructions. */
function stripJsonFences(text: string): string {
  const t = text.trim();
  const m = /```(?:json)?\s*\n?([\s\S]*?)\n?```/i.exec(t);
  if (m) {
    const inner = m[1]!.trim();
    if (inner.includes("{") && inner.includes("}")) return inner;
  }
  return t;
}

function parsePlanFromModelText(text: string): GeneratedDeepResearchPlan | null {
  const t = stripJsonFences(text.trim());
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(t.slice(start, end + 1)) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const o = parsed as Record<string, unknown>;
    const planTitle =
      typeof o.planTitle === "string" && o.planTitle.trim()
        ? clamp(o.planTitle, MAX_PLAN_TITLE_LEN)
        : "";
    const rawItems = o.items;
    if (!Array.isArray(rawItems)) return null;
    const items: DeepResearchPlanItem[] = [];
    for (const x of rawItems) {
      if (!x || typeof x !== "object") continue;
      const row = x as Record<string, unknown>;
      const title =
        typeof row.title === "string" && row.title.trim()
          ? clamp(row.title, MAX_TITLE_LEN)
          : "";
      const detail =
        typeof row.detail === "string" ? clamp(row.detail, MAX_DETAIL_LEN) : "";
      if (title) items.push({ title, detail });
    }
    if (items.length < MIN_STEPS) return null;
    return {
      planTitle: planTitle || "Research plan",
      items: items.slice(0, MAX_STEPS),
    };
  } catch {
    return null;
  }
}

/** Titles that match the old hardcoded fallback — model often copies them instead of tailoring. */
const GENERIC_PLAN_TITLE_KEYS = new Set(
  [
    "scope the question",
    "gather current sources",
    "compare options",
    "integrate evidence and tradeoffs",
  ].map((s) => s.toLowerCase())
);

function planItemsLookGeneric(items: DeepResearchPlanItem[]): boolean {
  if (items.length < MIN_STEPS) return true;
  let genericCount = 0;
  for (const it of items) {
    const t = it.title.trim().toLowerCase();
    if (GENERIC_PLAN_TITLE_KEYS.has(t)) genericCount += 1;
  }
  return genericCount >= 3;
}

type ResearchKind = "person" | "place" | "product_tech" | "general";

function inferResearchKind(msg: string): ResearchKind {
  const m = msg.toLowerCase();
  if (
    /\bwho is\b|who's\b|whos\b|biography|biographical|\bborn\b|\bplayer\b|\bathlete\b|\bcoach\b|high school hockey|college roster|\bceo\b|\bfounder\b|\bauthor\b/i.test(
      m
    )
  ) {
    return "person";
  }
  if (/\bwhere is\b|where's\b|located in|city of |county\b|township\b|neighborhood\b/i.test(m)) return "place";
  if (
    /\$\s*[\d,]+|\bgpu\b|\bcpu\b|\bmotherboard\b|\bddr[45]\b|\bpsu\b|\bpc build\b|thermal paste|bios\b|nvidia|ryzen|intel core/i.test(
      m
    )
  ) {
    return "product_tech";
  }
  return "general";
}

/** When the model fails JSON, still produce steps anchored on the user's actual topic (not PC-shopping boilerplate). */
function fallbackPlan(userMessage: string): GeneratedDeepResearchPlan {
  const line = userMessage.trim().split(/\r?\n/)[0]?.trim() ?? "";
  const topic = (line || userMessage.trim()).slice(0, 80) || "your question";
  const shortTopic = topic.length > 60 ? `${topic.slice(0, 57)}…` : topic;
  const kind = inferResearchKind(userMessage);
  const q = shortTopic.replace(/"/g, "'");

  if (kind === "person") {
    return {
      planTitle: `${shortTopic} — background`,
      items: [
        {
          title: "Disambiguate who this is",
          detail: `Confirm which real-world person "${q}" refers to (location, sport, school, team, employer).\nNote name collisions and pick the best match to the user's wording.`,
        },
        {
          title: "Official and roster-style sources",
          detail: `Search league, school, club, or team sites and sanctioned stats pages that mention "${q}".\nExtract role, level of play, seasons, and geography (e.g. county/program) when listed.`,
        },
        {
          title: "News, social, and independent mentions",
          detail: `Find local news, interviews, or reputable secondary coverage about "${q}".\nSeparate verifiable facts from opinion or fan content.`,
        },
        {
          title: "Synthesize a factual profile",
          detail: `Merge sources into a concise picture: who they are, where they play/work, notable achievements, and what is unknown or disputed.\nDo not invent biographical details.`,
        },
      ],
    };
  }

  if (kind === "place") {
    return {
      planTitle: `${shortTopic} — location research`,
      items: [
        {
          title: "Establish what place is meant",
          detail: `Clarify which "${q}" the user means (jurisdiction, venue, neighborhood).\nPull basic facts from maps, government, or official place pages.`,
        },
        {
          title: "Current context and characteristics",
          detail: `Gather up-to-date descriptions: demographics, boundaries, notable institutions, or events tied to "${q}".`,
        },
        {
          title: "Compare to nearby or similar places if relevant",
          detail: `When useful, contrast "${q}" with alternatives the user might confuse it with.\nCite what sources say, not guesses.`,
        },
        {
          title: "Integrate findings",
          detail: `Summarize agreed facts, conflicts between sources, and gaps.\nKeep everything anchored to "${q}".`,
        },
      ],
    };
  }

  if (kind === "product_tech") {
    return {
      planTitle: `${shortTopic} — research`,
      items: [
        {
          title: "Define the decision space",
          detail: `Restate what "${q}" is trying to optimize (budget, performance, use case, compatibility).\nList constraints that must be satisfied according to the question.`,
        },
        {
          title: "Gather current product and spec evidence",
          detail: `Find reviews, benchmarks, pricing, and manufacturer pages relevant to "${q}".\nCapture model names, numbers, and dates.`,
        },
        {
          title: "Compare viable alternatives",
          detail: `Contrast mainstream options users consider for "${q}" and their tradeoffs.\nAvoid how-to assembly steps; stay at research/compare level.`,
        },
        {
          title: "Synthesize evidence-backed takeaways",
          detail: `Summarize agreements, disagreements, and risks across sources for "${q}".\nFrame as research conclusions, not step-by-step build instructions.`,
        },
      ],
    };
  }

  return {
    planTitle: `${shortTopic} — research`,
    items: [
      {
        title: "Parse the user's intent",
        detail: `Extract the core question behind "${q}" and what would count as a complete answer.\nIdentify entities, time range, and what must be verified on the web.`,
      },
      {
        title: "Collect authoritative sources",
        detail: `Find high-quality pages (official docs, primary reporting, standards bodies, experts) that bear on "${q}".\nPrefer primary or specialist sources over generic SEO pages.`,
      },
      {
        title: "Compare viewpoints or options",
        detail: `Where "${q}" involves choices or debate, map the main positions and their supporting evidence.\nCall out uncertainty and controversy explicitly.`,
      },
      {
        title: "Integrate into a structured picture",
        detail: `Combine findings about "${q}" into clear claims with support from the corpus.\nNote conflicts, gaps, and what remains unknown.`,
      },
    ],
  };
}

export type GenerateDeepResearchPlanOpts = {
  /** Global + user + project + memory stack (same as chat), prepended so the plan respects account/project context. */
  stackedSystemPreamble?: string | null;
  /** Prior turns; the plan must follow the active research goal and ignore unrelated history. */
  conversationMessages?: OllamaChatMessage[] | null;
  numCtx: number;
  keepAlive: string;
};

/**
 * Non-stream plan: titled plan with 3–5 steps; each step has a headline and multi-line detail (no metrics).
 */
export async function generateDeepResearchPlan(
  ollamaBase: string,
  model: string,
  userMessage: string,
  opts: GenerateDeepResearchPlanOpts
): Promise<GeneratedDeepResearchPlan> {
  const trimmed = userMessage.trim().slice(0, 4000);
  if (!trimmed) return fallbackPlan("");

  const planSpec = `You output ONLY a single JSON object (no markdown fences, no commentary).
Shape:
{
  "planTitle": "Short readable name for this research (under ${MAX_PLAN_TITLE_LEN} chars, no quotes inside)",
  "items": [
    { "title": "Step headline", "detail": "2–4 lines: what this step will investigate on the web. Newlines between lines. MUST reference the user's actual topic (names, places, products, dates)." }
  ]
}

Tailoring (critical):
- ${SEARCH_QUERY_CONTEXT_RELEVANCE_RULES}
- Read the user's message and design ${MIN_STEPS}–${MAX_STEPS} DISTINCT steps for THAT question only.
- Every title and detail must be specific: repeat key entities from the user (e.g. person name, town, product) where natural. Generic workbook titles are forbidden.
- NEVER reuse these exact titles: "Scope the question", "Gather current sources", "Compare options", "Integrate evidence and tradeoffs" — they are banned templates.
- Examples of good titles for different asks:
  • "Who is X in Y?" → "Disambiguate which X in Y", "Roster and official bios", "Local news and stats coverage"
  • Product budget ask → "Define constraints from the question", "Shortlist candidates from reviews", "Price/compat check across retailers"
  • Policy/topic explainer → "Define terms and scope", "Primary sources and reporting", "Competing interpretations"

Research-only plan (mandatory):
- Each item is a RESEARCH OBJECTIVE: what to find, compare, or verify on the web — not homework you assign the user.
- Forbidden: hands-on how-to (assembly, BIOS, cabling, OS install) when the user did not ask for build steps.
- Wording: describe what research will uncover for this topic — not vague meta steps.

Rules:
- ${MIN_STEPS} to ${MAX_STEPS} items.
- Each title: under ${MAX_TITLE_LEN} chars, no numbering prefix.
- Each detail: concrete scope tied to the user's ask; under ${MAX_DETAIL_LEN} chars per item.
- No confidence scores, percentages, or coverage metrics.`;

  const stackedSystemPreamble = opts.stackedSystemPreamble;
  const conversationMessages = opts.conversationMessages;
  const numCtx = opts.numCtx;
  const keepAlive = opts.keepAlive;

  const preamble = stackedSystemPreamble?.trim();
  const system = preamble
    ? `${preamble}\n\n---\n\n${planSpec}`
    : planSpec;

  const userHint =
    "\n\nRespond with JSON only. planTitle and every item must clearly reflect THIS user message (names, places, subject).";

  const conversationBlock = conversationMessages?.length
    ? `${formatMessagesForSearchContext(conversationMessages)}\n\n---\n\n`
    : "";

  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const retryHint =
        attempt === 0
          ? ""
          : attempt === 1
            ? "\n\nPrevious output was invalid or used banned generic step titles. Use NEW specific titles; never: Scope the question / Gather current sources / Compare options / Integrate evidence."
            : "\n\nLast try failed parsing or was off-topic. Output ONLY the JSON object, starting with {, ending with }. Every title must name what to research about this exact ask.";
      const userContent =
        `${conversationBlock}Message that requested this research (design every step for THIS; ignore unrelated earlier chat):\n${trimmed}` +
        userHint +
        retryHint;
      const messages: OllamaChatMessage[] = [
        { role: "system", content: system },
        { role: "user", content: userContent },
      ];

      const res = await ollamaInferenceFetch(`${ollamaBase.replace(/\/$/, "")}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          messages,
          options: {
            temperature: attempt === 0 ? 0.22 : attempt === 1 ? 0.3 : 0.35,
            num_predict: 2400,
            num_ctx: numCtx,
          },
          keep_alive: keepAlive,
        }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) {
        break;
      }
      const data = await res.json();
      const raw = ollamaChatText(data);
      const parsed = parsePlanFromModelText(raw);
      if (
        parsed &&
        parsed.items.length >= MIN_STEPS &&
        !planItemsLookGeneric(parsed.items)
      ) {
        return parsed;
      }
    }
  } catch {
    /* fall through */
  }

  return fallbackPlan(trimmed);
}
