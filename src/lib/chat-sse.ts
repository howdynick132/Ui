import type { DeepResearchPlanItem } from "@/lib/deep-research-types";
import type { DetailedSearchActivity, DetailedSearchRound } from "@/lib/detailed-web-search";

export function parseSseBlocks(buffer: string): { events: string[]; rest: string } {
  const events: string[] = [];
  let rest = buffer;
  for (;;) {
    const idx = rest.indexOf("\n\n");
    if (idx === -1) break;
    events.push(rest.slice(0, idx));
    rest = rest.slice(idx + 2);
  }
  return { events, rest };
}

export type ChatSseSearchPayload = {
  status: string;
  message?: string;
  intro?: string;
  queries?: string[];
  siteCount?: number;
  error?: string;
  mode?: "normal" | "detailed";
  rounds?: DetailedSearchRound[];
  activeRound?: number;
  activity?: DetailedSearchActivity;
};

function parseDetailedSearchRoundsFromWire(raw: unknown): DetailedSearchRound[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const rounds: DetailedSearchRound[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const round = typeof o.round === "number" ? o.round : 0;
    const queries = Array.isArray(o.queries)
      ? (o.queries as unknown[]).filter((x): x is string => typeof x === "string")
      : [];
    const sources: Array<{ title: string; url: string }> = [];
    if (Array.isArray(o.sources)) {
      for (const s of o.sources) {
        if (!s || typeof s !== "object") continue;
        const src = s as Record<string, unknown>;
        const url = typeof src.url === "string" ? src.url : "";
        const title = typeof src.title === "string" ? src.title : url;
        if (url) sources.push({ title, url });
      }
    }
    const summary = typeof o.summary === "string" ? o.summary : "";
    const decision =
      o.decision === "continue" || o.decision === "sufficient" || o.decision === "max_rounds"
        ? o.decision
        : undefined;
    const nextQueries = Array.isArray(o.nextQueries)
      ? (o.nextQueries as unknown[]).filter((x): x is string => typeof x === "string")
      : undefined;
    if (round > 0) {
      rounds.push({
        round,
        queries,
        sources,
        summary,
        ...(decision ? { decision } : {}),
        ...(nextQueries?.length ? { nextQueries } : {}),
      });
    }
  }
  return rounds.length ? rounds : undefined;
}

function parseDetailedSearchActivityFromWire(raw: unknown): DetailedSearchActivity | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const phase = o.phase;
  const round = typeof o.round === "number" ? o.round : 0;
  if (
    round < 1 ||
    (phase !== "planning_queries" &&
      phase !== "searching" &&
      phase !== "summarizing" &&
      phase !== "assessing")
  ) {
    return undefined;
  }
  const plannedQueries = Array.isArray(o.plannedQueries)
    ? (o.plannedQueries as unknown[]).filter((x): x is string => typeof x === "string")
    : undefined;
  return {
    phase,
    round,
    ...(plannedQueries?.length ? { plannedQueries } : {}),
  };
}

function searchPayloadFromWire(payload: ChatSsePayload): ChatSseSearchPayload | null {
  if (payload.type !== "search" || !payload.status) return null;
  const rounds = parseDetailedSearchRoundsFromWire(payload.rounds);
  const activity = parseDetailedSearchActivityFromWire(
    (payload as { activity?: unknown }).activity
  );
  return {
    status: payload.status,
    message:
      typeof payload.message === "string" && payload.message.trim()
        ? payload.message.trim()
        : undefined,
    intro:
      typeof payload.intro === "string" && payload.intro.trim() ? payload.intro.trim() : undefined,
    queries: Array.isArray(payload.queries)
      ? (payload.queries as string[]).filter((x) => typeof x === "string")
      : undefined,
    siteCount: typeof payload.siteCount === "number" ? payload.siteCount : undefined,
    error: typeof payload.error === "string" ? payload.error : undefined,
    ...(payload.mode === "detailed" ? { mode: "detailed" as const } : {}),
    ...(rounds ? { rounds } : {}),
    ...(typeof payload.activeRound === "number" ? { activeRound: payload.activeRound } : {}),
    ...(activity ? { activity } : {}),
  };
}

export type ChatSseDeepResearchPayload = {
  phase: string;
  /** Server-only reconnect hydrate: full merged DR UI state (see `normalizeLiveDrSnapshot`). */
  snapshot?: unknown;
  planTitle?: string;
  /** Wall-clock ms from execute start through final answer (server-measured). */
  durationMs?: number;
  /** Assistant message id for the plan row (phase awaiting_start). */
  assistantMessageId?: string;
  planItems?: DeepResearchPlanItem[];
  stepIndex?: number;
  stepTitle?: string;
  /** 1-based search round within the current plan step (optional UI hint). */
  stepRound?: number;
  status?: string;
  queries?: string[];
  finding?: string;
  stepResults?: Array<{
    title: string;
    queries: string[];
    finding: string;
    searchError?: string;
  }>;
};

export type ChatSseNoticePayload = {
  code: string;
  message: string;
};

export type ChatSsePayload = {
  type?: string;
  code?: string;
  fullThinking?: string;
  /** Smoothed reasoning throughput (tokens/s), from server estimator. */
  thinkingTokensPerSec?: number;
  fullContent?: string;
  message?: string;
  thinking?: string;
  title?: string;
  stats?: Record<string, unknown>;
  assistantMessageId?: string;
  status?: string;
  intro?: string;
  queries?: string[];
  siteCount?: number;
  error?: string;
  mode?: "normal" | "detailed";
  rounds?: DetailedSearchRound[];
  activeRound?: number;
  phase?: string;
  planTitle?: string;
  planItems?: unknown;
  stepIndex?: number;
  stepTitle?: string;
  stepRound?: number;
  finding?: string;
  stepResults?: ChatSseDeepResearchPayload["stepResults"];
  durationMs?: number;
  /** Wire field for `phase: "live_snapshot"` (parsed into `snapshot`). */
  snapshot?: unknown;
  content?: string;
};

export type ChatSseStartDetail = {
  /** Deep research execute: bind live panel to this assistant row on reconnect. */
  planAssistantMessageId?: string;
  /** Normal/regenerate chat: bind live answer tokens to this assistant row on reconnect. */
  assistantMessageId?: string;
};

function startDetailFromPayload(payload: ChatSsePayload): ChatSseStartDetail | undefined {
  const planRaw = (payload as { planAssistantMessageId?: string }).planAssistantMessageId;
  const planId =
    typeof planRaw === "string" && planRaw.trim() ? planRaw.trim() : undefined;
  const normalRaw = payload.assistantMessageId;
  const normalId =
    typeof normalRaw === "string" && normalRaw.trim() ? normalRaw.trim() : undefined;
  if (!planId && !normalId) return undefined;
  return {
    ...(planId ? { planAssistantMessageId: planId } : {}),
    ...(normalId ? { assistantMessageId: normalId } : {}),
  };
}

export type ChatSseCalibrationPayload = { phase?: string; message?: string };

export type ChatSseOllamaRestartingPayload = { phase: string; message?: string };

export type ChatSseHandlers = {
  onStart?: (detail?: ChatSseStartDetail) => void;
  onCalibration?: (payload: ChatSseCalibrationPayload) => void;
  onSearch?: (payload: ChatSseSearchPayload) => void;
  onDeepResearch?: (payload: ChatSseDeepResearchPayload) => void;
  onOllamaRestarting?: (payload: ChatSseOllamaRestartingPayload) => void;
  onNotice?: (payload: ChatSseNoticePayload) => void;
  onThinking: (full: string, meta?: { thinkingTokensPerSec?: number }) => void;
  onDelta: (full: string) => void;
  onTitle?: (title: string) => void;
  onDone?: (payload: { stats?: Record<string, unknown>; assistantMessageId?: string }) => void;
  onMemoryProposal?: (content: string) => void;
  onError: (message: string) => void;
};

export type ConsumeChatSseOptions = {
  signal?: AbortSignal;
};

function parsePlanItemsFromPayload(raw: unknown): DeepResearchPlanItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: DeepResearchPlanItem[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const title = typeof o.title === "string" ? o.title.trim() : "";
    const detail = typeof o.detail === "string" ? o.detail : "";
    if (title) out.push({ title, detail });
  }
  return out.length ? out : undefined;
}

function deepResearchPayloadFrom(
  payload: ChatSsePayload
): ChatSseDeepResearchPayload | null {
  if (payload.type !== "deepResearch" || typeof payload.phase !== "string") return null;
  if (payload.phase === "live_snapshot") {
    const snap = payload.snapshot;
    if (snap && typeof snap === "object") {
      return {
        phase: "live_snapshot",
        snapshot: snap,
      };
    }
    return { phase: "live_snapshot" };
  }
  const stepResults = Array.isArray(payload.stepResults)
    ? (payload.stepResults as ChatSseDeepResearchPayload["stepResults"])
    : undefined;
  const planItems = parsePlanItemsFromPayload(payload.planItems);
  const queries = Array.isArray(payload.queries)
    ? (payload.queries as string[]).filter((x) => typeof x === "string")
    : undefined;
  const planTitle =
    typeof payload.planTitle === "string" && payload.planTitle.trim()
      ? payload.planTitle.trim()
      : undefined;
  return {
    phase: payload.phase,
    ...(planTitle ? { planTitle } : {}),
    ...(typeof payload.durationMs === "number" && Number.isFinite(payload.durationMs)
      ? { durationMs: payload.durationMs }
      : {}),
    ...(typeof payload.assistantMessageId === "string" && payload.assistantMessageId.trim()
      ? { assistantMessageId: payload.assistantMessageId.trim() }
      : {}),
    ...(planItems?.length ? { planItems } : {}),
    ...(typeof payload.stepIndex === "number" ? { stepIndex: payload.stepIndex } : {}),
    ...(typeof payload.stepTitle === "string" ? { stepTitle: payload.stepTitle } : {}),
    ...(typeof payload.stepRound === "number" ? { stepRound: payload.stepRound } : {}),
    ...(typeof payload.status === "string" ? { status: payload.status } : {}),
    ...(queries?.length ? { queries } : {}),
    ...(typeof payload.finding === "string" ? { finding: payload.finding } : {}),
    ...(stepResults?.length ? { stepResults } : {}),
  };
}

/** Parse a registry/SSE `deepResearch` event object (e.g. replay or liveJob). */
export function deepResearchPayloadFromWire(
  payload: Record<string, unknown>
): ChatSseDeepResearchPayload | null {
  return deepResearchPayloadFrom(payload as ChatSsePayload);
}

export async function consumeChatMessageSse(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  handlers: ChatSseHandlers,
  options?: ConsumeChatSseOptions
): Promise<void> {
  const signal = options?.signal;
  const dec = new TextDecoder();
  let buf = "";
  try {
    while (true) {
      if (signal?.aborted) {
        try {
          await reader.cancel();
        } catch {
          /* ignore */
        }
        break;
      }
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const { events, rest } = parseSseBlocks(buf);
      buf = rest;
      for (const ev of events) {
        for (const line of ev.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;
          let payload: ChatSsePayload;
          try {
            payload = JSON.parse(raw) as ChatSsePayload;
          } catch {
            continue;
          }
          if (payload.type === "start") {
            handlers.onStart?.(startDetailFromPayload(payload));
          }
          if (payload.type === "calibration" && handlers.onCalibration) {
            const phase = typeof payload.phase === "string" ? payload.phase : undefined;
            const message =
              typeof payload.message === "string" && payload.message.trim()
                ? payload.message.trim()
                : phase === "complete"
                  ? ""
                  : "Calibrating model...";
            handlers.onCalibration({ phase, message });
          }
          if (payload.type === "search" && handlers.onSearch) {
            const searchPayload = searchPayloadFromWire(payload);
            if (searchPayload) handlers.onSearch(searchPayload);
          }
          const drPayload = deepResearchPayloadFrom(payload);
          if (drPayload && handlers.onDeepResearch) {
            handlers.onDeepResearch(drPayload);
          }
          if (payload.type === "ollama_restarting" && handlers.onOllamaRestarting) {
            const phase =
              typeof payload.phase === "string" && payload.phase.trim() ? payload.phase.trim() : "running";
            const message = typeof payload.message === "string" && payload.message.trim() ? payload.message : undefined;
            handlers.onOllamaRestarting({ phase, message });
          }
          if (
            payload.type === "notice" &&
            typeof payload.code === "string" &&
            typeof payload.message === "string" &&
            handlers.onNotice
          ) {
            handlers.onNotice({ code: payload.code, message: payload.message });
          }
          if (payload.type === "thinking" && typeof payload.fullThinking === "string") {
            const tps = payload.thinkingTokensPerSec;
            handlers.onThinking(
              payload.fullThinking,
              typeof tps === "number" && Number.isFinite(tps)
                ? { thinkingTokensPerSec: tps }
                : undefined
            );
          }
          if (payload.type === "delta" && typeof payload.fullContent === "string") {
            handlers.onDelta(payload.fullContent);
          }
          if (payload.type === "title" && typeof payload.title === "string") {
            handlers.onTitle?.(payload.title);
          }
          if (payload.type === "error") {
            handlers.onError((payload.message as string) ?? "Stream error");
          }
          if (
            payload.type === "memory_proposal" &&
            typeof payload.content === "string" &&
            payload.content.trim() &&
            handlers.onMemoryProposal
          ) {
            handlers.onMemoryProposal(payload.content.trim());
          }
          if (payload.type === "done") {
            handlers.onDone?.({
              stats: payload.stats as Record<string, unknown> | undefined,
              assistantMessageId: payload.assistantMessageId as string | undefined,
            });
          }
        }
      }
    }
    for (const line of buf.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const raw = trimmed.slice(5).trim();
      if (!raw) continue;
      let payload: ChatSsePayload;
      try {
        payload = JSON.parse(raw) as ChatSsePayload;
      } catch {
        continue;
      }
      if (payload.type === "start") {
        handlers.onStart?.(startDetailFromPayload(payload));
      }
      if (payload.type === "calibration" && handlers.onCalibration) {
        const phase = typeof payload.phase === "string" ? payload.phase : undefined;
        const message =
          typeof payload.message === "string" && payload.message.trim()
            ? payload.message.trim()
            : phase === "complete"
              ? ""
              : "Calibrating model...";
        handlers.onCalibration({ phase, message });
      }
      if (payload.type === "search" && handlers.onSearch) {
        const searchPayload = searchPayloadFromWire(payload);
        if (searchPayload) handlers.onSearch(searchPayload);
      }
      const drPayloadFlush = deepResearchPayloadFrom(payload);
      if (drPayloadFlush && handlers.onDeepResearch) {
        handlers.onDeepResearch(drPayloadFlush);
      }
      if (payload.type === "ollama_restarting" && handlers.onOllamaRestarting) {
        const phase =
          typeof payload.phase === "string" && payload.phase.trim() ? payload.phase.trim() : "running";
        const message = typeof payload.message === "string" && payload.message.trim() ? payload.message : undefined;
        handlers.onOllamaRestarting({ phase, message });
      }
      if (
        payload.type === "notice" &&
        typeof payload.code === "string" &&
        typeof payload.message === "string" &&
        handlers.onNotice
      ) {
        handlers.onNotice({ code: payload.code, message: payload.message });
      }
      if (payload.type === "thinking" && typeof payload.fullThinking === "string") {
        const tps = payload.thinkingTokensPerSec;
        handlers.onThinking(
          payload.fullThinking,
          typeof tps === "number" && Number.isFinite(tps)
            ? { thinkingTokensPerSec: tps }
            : undefined
        );
      }
      if (payload.type === "delta" && typeof payload.fullContent === "string") {
        handlers.onDelta(payload.fullContent);
      }
      if (payload.type === "title" && typeof payload.title === "string") {
        handlers.onTitle?.(payload.title);
      }
      if (payload.type === "error") {
        handlers.onError((payload.message as string) ?? "Stream error");
      }
      if (
        payload.type === "memory_proposal" &&
        typeof payload.content === "string" &&
        payload.content.trim() &&
        handlers.onMemoryProposal
      ) {
        handlers.onMemoryProposal(payload.content.trim());
      }
      if (payload.type === "done") {
        handlers.onDone?.({
          stats: payload.stats as Record<string, unknown> | undefined,
          assistantMessageId: payload.assistantMessageId as string | undefined,
        });
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* ignore */
    }
  }
}
