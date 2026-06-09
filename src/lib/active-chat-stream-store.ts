/**
 * Holds in-flight SSE state per chat so streaming continues when the user navigates away
 * from ChatRoom. ChatRoom subscribes via useSyncExternalStore to render live tokens on return.
 */

import { useSyncExternalStore } from "react";
import type { DeepResearchPlanItem } from "@/lib/deep-research-types";
import type { LiveJobSnapshot } from "@/lib/stream-registry";
import {
  growThinkingSegment,
  resolveLiveThinkingSegments,
  resolvePostSearchThinkingText,
} from "@/lib/thinking-segments";
import type { DetailedSearchActivity, DetailedSearchRound } from "@/lib/detailed-web-search";
import {
  extractPostSearchReasoningFromContent,
  stripInternalAnswerArtifacts,
} from "@/lib/web-search-tool";

export type ActiveStreamSearchState =
  | {
      status: "running";
      mode?: "detailed";
      rounds?: DetailedSearchRound[];
      queries?: string[];
      activity?: DetailedSearchActivity;
    }
  | {
      status: "complete";
      mode?: "detailed";
      rounds?: DetailedSearchRound[];
      queries: string[];
      siteCount: number;
      error?: string;
    };

/** SSE patch shape for web search (heartbeats often omit rounds/queries/mode). */
export type StreamSearchSsePatch = {
  status: string;
  queries?: string[];
  siteCount?: number;
  error?: string;
  mode?: "normal" | "detailed";
  rounds?: DetailedSearchRound[];
  activity?: DetailedSearchActivity;
};

/**
 * Merge an incoming search SSE event into existing stream state.
 * Heartbeat `running` events carry no rounds/queries — must not wipe prior progress.
 */
export function mergeStreamSearchFromSse(
  prev: ActiveStreamSearchState | null,
  patch: StreamSearchSsePatch
): ActiveStreamSearchState | null {
  const prevRunning = prev?.status === "running" ? prev : null;
  const prevComplete = prev?.status === "complete" ? prev : null;

  if (patch.status === "complete") {
    return {
      status: "complete",
      queries: patch.queries ?? prevComplete?.queries ?? prevRunning?.queries ?? [],
      siteCount: patch.siteCount ?? prevComplete?.siteCount ?? 0,
      ...(patch.mode === "detailed" || prev?.mode === "detailed" ? { mode: "detailed" as const } : {}),
      ...(patch.rounds?.length
        ? { rounds: patch.rounds }
        : prev?.rounds?.length
          ? { rounds: prev.rounds }
          : {}),
      ...(patch.error
        ? { error: patch.error }
        : prevComplete?.error
          ? { error: prevComplete.error }
          : {}),
    };
  }

  if (
    patch.status === "running" ||
    patch.status === "round" ||
    (patch.status === "queries" && patch.queries?.length)
  ) {
    const mode =
      patch.mode === "detailed"
        ? ("detailed" as const)
        : patch.mode === "normal"
          ? undefined
          : prevRunning?.mode ?? prevComplete?.mode;
    const rounds =
      patch.rounds?.length ? patch.rounds : prevRunning?.rounds ?? prevComplete?.rounds;
    const queries =
      patch.queries?.length ? patch.queries : prevRunning?.queries ?? prevComplete?.queries;
    const activity =
      patch.activity ??
      (patch.status === "round" ? undefined : prevRunning?.activity);

    return {
      status: "running",
      ...(mode ? { mode } : {}),
      ...(rounds?.length ? { rounds } : {}),
      ...(queries?.length ? { queries } : {}),
      ...(activity ? { activity } : {}),
    };
  }

  return prev;
}

/** In-flight Research panel state (mirrors SSE, no metrics). */
export type ActiveStreamDeepResearchSnapshot = {
  uiPhase: string;
  planTitle: string | null;
  planItems: DeepResearchPlanItem[];
  activeStepIndex: number | null;
  activeStepTitle: string | null;
  activeQueries: string[] | null;
  stepActivityStatus: string | null;
  findingsByStep: Array<{ title: string; finding: string; queries?: string[] }>;
  /** Set when execute finishes (ms, wall-clock). */
  durationMs: number | null;
  /** Plan assistant row id — set when plan stream reaches awaiting_start so Start works before SSE closes. */
  assistantMessageId: string | null;
};

export type ActiveChatStreamSnapshot = {
  /** Model name frozen when the stream started (picker may change while loading). */
  requestModel: string;
  bootingModel: boolean;
  streamThinking: string;
  /** Reasoning accumulated before the first web_search tool call (frozen at search/running). */
  streamThinkingBeforeSearch: string | null;
  /** Post-search reasoning frozen after search completes; never shrinks when the answer streams. */
  streamPostSearchThinking: string | null;
  /** Smoothed estimate (tokens/s) while reasoning streams; null if unknown. */
  streamThinkingTokensPerSec: number | null;
  streamText: string;
  /** Intro sentence streamed before web search (for correct UI order). */
  streamSearchIntro: string | null;
  streamSearch: ActiveStreamSearchState | null;
  streamDeepResearch: ActiveStreamDeepResearchSnapshot | null;
  /**
   * Assistant message id that should receive live `streamDeepResearch` + answer tokens during
   * research execute (`deepResearchExecute`). Survives ChatRoom unmount so returning to the chat still merges the stream
   * into the correct row (not a duplicate bottom panel).
   */
  streamDeepResearchBoundMessageId: string | null;
  /**
   * Normal/regenerate chat: merge live `streamText` / thinking / web search into this assistant row
   * (same idea as `streamDeepResearchBoundMessageId` for research execute).
   */
  streamNormalBoundMessageId: string | null;
  /** First-run model calibration status (cleared when tokens, search, or DR begin). */
  streamCalibrationMessage: string | null;
  /** Ollama GPU recovery: show spinner + message (like thinking). */
  streamOllamaRestarting: string | null;
};

const defaultSnapshot = (requestModel: string): ActiveChatStreamSnapshot => ({
  requestModel: requestModel.trim() || "Assistant",
  bootingModel: true,
  streamThinking: "",
  streamThinkingBeforeSearch: null,
  streamPostSearchThinking: null,
  streamThinkingTokensPerSec: null,
  streamText: "",
  streamSearchIntro: null,
  streamSearch: null,
  streamDeepResearch: null,
  streamDeepResearchBoundMessageId: null,
  streamNormalBoundMessageId: null,
  streamCalibrationMessage: null,
  streamOllamaRestarting: null,
});

type Entry = {
  abort: AbortController;
  snapshot: ActiveChatStreamSnapshot;
  /**
   * False when snapshot was hydrated from GET /messages `liveJob` but GET /stream is not consuming yet.
   * True when this tab owns an active SSE reader (POST body or GET /stream).
   */
  sseConnected: boolean;
};

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
/** Subscribers that only care which chats have an in-flight stream (e.g. sidebar spinners), not token deltas. */
const presenceListeners = new Set<() => void>();
let generation = 0;
let presenceGeneration = 0;

function bump() {
  generation += 1;
  for (const l of listeners) l();
}

function bumpPresence() {
  presenceGeneration += 1;
  for (const l of presenceListeners) l();
}

export function subscribeActiveChatStreams(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export function subscribeActiveChatStreamPresence(onChange: () => void) {
  presenceListeners.add(onChange);
  return () => presenceListeners.delete(onChange);
}

export function getActiveChatStreamsGeneration(): number {
  return generation;
}

export function getActiveChatStreamPresenceGeneration(): number {
  return presenceGeneration;
}

export function isChatStreamActive(chatId: string): boolean {
  return entries.has(chatId);
}

export function getActiveChatStreamSnapshot(chatId: string): ActiveChatStreamSnapshot | null {
  return entries.get(chatId)?.snapshot ?? null;
}

export function getActiveChatStreamSseConnected(chatId: string): boolean {
  return entries.get(chatId)?.sseConnected ?? false;
}

function parseDetailedSearchRounds(raw: unknown): DetailedSearchRound[] | undefined {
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

function parseDetailedSearchActivity(raw: unknown): DetailedSearchActivity | undefined {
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

function streamSearchFromLiveEvent(
  ev: Record<string, unknown> | null | undefined
): ActiveStreamSearchState | null {
  if (!ev || ev.type !== "search") return null;
  const status = ev.status;
  const mode = ev.mode === "detailed" ? "detailed" : undefined;
  const rounds = parseDetailedSearchRounds(ev.rounds);
  const queriesFromEv = Array.isArray(ev.queries)
    ? (ev.queries as unknown[]).filter((x): x is string => typeof x === "string")
    : undefined;
  const activity =
    status === "round" ? undefined : parseDetailedSearchActivity(ev.activity);

  if (status === "running" || status === "round") {
    return {
      status: "running",
      ...(mode ? { mode } : {}),
      ...(rounds ? { rounds } : {}),
      ...(queriesFromEv?.length ? { queries: queriesFromEv } : {}),
      ...(activity ? { activity } : {}),
    };
  }
  if (status === "queries" && queriesFromEv) {
    return {
      status: "running",
      queries: queriesFromEv,
      ...(mode ? { mode } : {}),
      ...(rounds ? { rounds } : {}),
    };
  }
  if (status === "complete") {
    const queries = queriesFromEv ?? [];
    const siteCount = typeof ev.siteCount === "number" ? ev.siteCount : 0;
    const error = typeof ev.error === "string" ? ev.error : undefined;
    return {
      status: "complete",
      queries,
      siteCount,
      ...(mode ? { mode } : {}),
      ...(rounds ? { rounds } : {}),
      ...(error ? { error } : {}),
    };
  }
  return null;
}

/** Best-effort post-search reasoning from live stream snapshot (thinking + content channels). */
export function resolvePostSearchThinkingFromSnapshot(
  snap: Pick<
    ActiveChatStreamSnapshot,
    | "streamThinking"
    | "streamThinkingBeforeSearch"
    | "streamPostSearchThinking"
    | "streamSearch"
    | "streamSearchIntro"
    | "streamText"
  >
): string {
  const hasSearch = Boolean(snap.streamSearch || snap.streamSearchIntro);
  if (!hasSearch || snap.streamSearch?.status === "running") return "";
  const fromThinking = resolvePostSearchThinkingText(
    snap.streamThinking,
    snap.streamThinkingBeforeSearch,
    snap.streamPostSearchThinking,
    true
  );
  let body = snap.streamText?.trim() ?? "";
  const intro = snap.streamSearchIntro?.trim() ?? "";
  if (intro && body.startsWith(intro)) body = body.slice(intro.length).trimStart();
  const fromContent = extractPostSearchReasoningFromContent(
    stripInternalAnswerArtifacts(body)
  );
  return growThinkingSegment(fromThinking, fromContent);
}

export function growStreamPostSearchThinking(chatId: string, candidate: string): void {
  const c = candidate.trim();
  if (!c) return;
  const snap = entries.get(chatId)?.snapshot;
  if (!snap?.streamSearch || snap.streamSearch.status === "running") return;
  const next = growThinkingSegment(snap.streamPostSearchThinking ?? "", c);
  if (next === (snap.streamPostSearchThinking ?? "").trim()) return;
  patchActiveChatStream(chatId, { streamPostSearchThinking: next });
}

/** Latch post-search reasoning from streamed answer `content` (models often use content, not thinking). */
export function growStreamPostSearchThinkingFromContent(chatId: string, fullContent: string): void {
  const snap = entries.get(chatId)?.snapshot;
  if (!snap?.streamSearch || snap.streamSearch.status === "running") return;
  const intro = snap.streamSearchIntro?.trim() ?? "";
  let body = fullContent.trim();
  if (intro && body.startsWith(intro)) body = body.slice(intro.length).trimStart();
  const reasoning = extractPostSearchReasoningFromContent(body);
  if (reasoning) growStreamPostSearchThinking(chatId, reasoning);
}

export function growStreamPostSearchThinkingFromFullThinking(chatId: string, fullThinking: string): void {
  const snap = entries.get(chatId)?.snapshot;
  if (!snap?.streamSearch || snap.streamSearch.status === "running") return;
  const { post } = resolveLiveThinkingSegments(
    fullThinking,
    snap.streamThinkingBeforeSearch,
    true
  );
  if (post) growStreamPostSearchThinking(chatId, post);
}

export function snapshotFromLiveJob(
  requestModel: string,
  job: LiveJobSnapshot
): ActiveChatStreamSnapshot {
  const streamSearch = streamSearchFromLiveEvent(job.lastSearch ?? undefined);
  const streamSearchIntro =
    typeof job.lastSearchIntro === "string" && job.lastSearchIntro.trim()
      ? job.lastSearchIntro.trim()
      : null;
  const streamDeepResearch = job.deepResearchUi;
  const hasTokens = Boolean(job.fullThinking.trim() || job.fullContent.trim());
  const hasDr = streamDeepResearch !== null;
  const hasSearch = streamSearch !== null || streamSearchIntro !== null;
  const drBound =
    job.kind === "dr_execute" && job.assistantMessageId ? job.assistantMessageId : null;
  const normalBound =
    job.kind === "chat" && job.assistantMessageId ? job.assistantMessageId : null;
  return {
    requestModel: (requestModel.trim() || job.model.trim() || "Assistant").trim() || "Assistant",
    bootingModel: !hasTokens && !hasDr && !hasSearch,
    streamCalibrationMessage: null,
    streamThinking: job.fullThinking,
    streamThinkingBeforeSearch:
      typeof job.thinkingBeforeSearch === "string" && job.thinkingBeforeSearch.trim()
        ? job.thinkingBeforeSearch
        : null,
    streamPostSearchThinking:
      streamSearch?.status !== "running"
        ? (() => {
            const { post } = resolveLiveThinkingSegments(
              job.fullThinking,
              typeof job.thinkingBeforeSearch === "string" ? job.thinkingBeforeSearch : null,
              true
            );
            return post || null;
          })()
        : null,
    streamThinkingTokensPerSec:
      typeof job.thinkingTokensPerSec === "number" && Number.isFinite(job.thinkingTokensPerSec)
        ? job.thinkingTokensPerSec
        : null,
    streamText: job.fullContent,
    streamSearchIntro,
    streamSearch,
    streamDeepResearch,
    streamDeepResearchBoundMessageId: drBound,
    streamNormalBoundMessageId: normalBound,
    streamOllamaRestarting: null,
  };
}

export function beginActiveChatStream(
  chatId: string,
  abort: AbortController,
  requestModel: string
): void {
  const added = !entries.has(chatId);
  entries.set(chatId, {
    abort,
    snapshot: defaultSnapshot(requestModel),
    sseConnected: true,
  });
  bump();
  if (added) bumpPresence();
}

/**
 * Server reports `streamActive` but we have no `liveJob` payload yet — still block composer as "in progress"
 * until GET `/stream` attaches (`sseConnected` false until `markActiveChatStreamSseConnected`).
 */
export function beginRemoteStreamPlaceholder(
  chatId: string,
  abort: AbortController,
  requestModel: string
): void {
  const added = !entries.has(chatId);
  entries.set(chatId, {
    abort,
    snapshot: defaultSnapshot(requestModel),
    sseConnected: false,
  });
  bump();
  if (added) bumpPresence();
}

/**
 * Hydrate client mirror from GET /messages `liveJob` before GET /stream attaches.
 * `sseConnected` stays false until `markActiveChatStreamSseConnected`.
 */
export function beginStreamHydratedFromLiveJob(
  chatId: string,
  abort: AbortController,
  requestModel: string,
  job: LiveJobSnapshot
): void {
  const added = !entries.has(chatId);
  entries.set(chatId, {
    abort,
    snapshot: snapshotFromLiveJob(requestModel, job),
    sseConnected: false,
  });
  bump();
  if (added) bumpPresence();
}

/** Swap abort when GET /stream opens after hydrate; does not reset snapshot. */
export function replaceActiveChatStreamAbort(chatId: string, abort: AbortController): void {
  const e = entries.get(chatId);
  if (!e) return;
  try {
    e.abort.abort();
  } catch {
    /* ignore */
  }
  e.abort = abort;
  bump();
}

export function markActiveChatStreamSseConnected(chatId: string): void {
  const e = entries.get(chatId);
  if (!e) return;
  e.sseConnected = true;
  bump();
}

/** Begin or rehydrate for GET /stream when there was no prior hydrate (e.g. rare race). */
export function reattachActiveChatStream(
  chatId: string,
  abort: AbortController,
  requestModel: string,
  liveJob?: LiveJobSnapshot | null
): void {
  if (liveJob) {
    beginStreamHydratedFromLiveJob(chatId, abort, requestModel, liveJob);
  } else {
    beginActiveChatStream(chatId, abort, requestModel);
  }
}

export function patchActiveChatStream(
  chatId: string,
  patch: Partial<ActiveChatStreamSnapshot>
): void {
  const e = entries.get(chatId);
  if (!e) return;
  e.snapshot = { ...e.snapshot, ...patch };
  bump();
}

export function endActiveChatStream(chatId: string): void {
  if (!entries.delete(chatId)) return;
  bump();
  bumpPresence();
}

export function abortActiveChatStream(chatId: string): void {
  entries.get(chatId)?.abort.abort();
}

/** After a stream ends, mounted ChatRoom for this id should refetch messages. */
export const CHAT_ENSURE_FRESH_EVENT = "chat:ensure-fresh" as const;

export function dispatchChatEnsureFresh(chatId: string) {
  window.dispatchEvent(new CustomEvent(CHAT_ENSURE_FRESH_EVENT, { detail: { chatId } }));
}

export function useActiveChatStreamSnapshot(chatId: string): ActiveChatStreamSnapshot | null {
  return useSyncExternalStore(
    subscribeActiveChatStreams,
    () => getActiveChatStreamSnapshot(chatId),
    () => null
  );
}

/** Re-render when any chat stream changes (high frequency during tokens; prefer `useActiveChatStreamPresenceGeneration` for sidebar). */
export function useActiveChatStreamsGeneration(): number {
  return useSyncExternalStore(
    subscribeActiveChatStreams,
    () => getActiveChatStreamsGeneration(),
    () => 0
  );
}

/** Re-render when a chat id gains or loses an in-flight stream entry (sidebar spinners), not on token patches. */
export function useActiveChatStreamPresenceGeneration(): number {
  return useSyncExternalStore(
    subscribeActiveChatStreamPresence,
    () => getActiveChatStreamPresenceGeneration(),
    () => 0
  );
}
