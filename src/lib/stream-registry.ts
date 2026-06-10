/**
 * In-memory registry of active chat generations (one per chat at a time).
 * Decouples Ollama streaming from any single HTTP connection so clients can reconnect.
 *
 * High-frequency `thinking` / `delta` frames are not stored for replay (only latest mirrors on
 * the entry). Reconnects get a short synthetic hydrate + bounded discrete events.
 */

import type { ActiveStreamDeepResearchSnapshot } from "@/lib/active-chat-stream-store";
import { clampConcurrentStreamsSetting } from "@/lib/concurrent-stream-limit";
import { deepResearchPayloadFromWire } from "@/lib/chat-sse";
import { mergeDeepResearchSseIntoState } from "@/lib/deep-research-stream-merge";

export type StreamKind = "chat" | "dr_plan" | "dr_execute";

export type StreamTerminalStatus = "active" | "completed" | "failed" | "cancelled";

export type StreamEvent = Record<string, unknown>;

export type LiveJobSnapshot = {
  kind: StreamKind;
  model: string;
  assistantMessageId: string | null;
  phase: "active";
  fullThinking: string;
  fullContent: string;
  /** Latest smoothed estimate from server (chars + eval_count); drives thinking spinner speed. */
  thinkingTokensPerSec: number | null;
  lastEventSeq: number;
  /** Last `search` event (running/queries/complete) for web-search hydrate. */
  lastSearch: StreamEvent | null;
  /** Intro sentence from search/running (shown before the search panel). */
  lastSearchIntro: string | null;
  /** Reasoning snapshot at search/running (pre-search thinking block on reconnect). */
  thinkingBeforeSearch: string | null;
  /** Merged DR panel state (incremental merge on server; no per-chunk replay buffer). */
  deepResearchUi: ActiveStreamDeepResearchSnapshot | null;
};

const DISCRETE_REPLAY_MAX = 128;
const TERMINAL_TAIL_MAX = 8;

export type ActiveStreamEntry = {
  chatId: string;
  assistantMessageId: string | null;
  kind: StreamKind;
  model: string;
  content: string;
  thinking: string;
  lastThinkingTokensPerSec: number | null;
  /** Monotonic id assigned on emit; high-water for `liveJob` and replay. */
  nextEventSeq: number;
  lastSearch: StreamEvent | null;
  lastSearchIntro: string | null;
  thinkingBeforeSearch: string | null;
  lastDeepResearch: StreamEvent | null;
  /** Incremental merged DR UI for GET /messages and synthetic reconnect snapshot. */
  drMerged: ActiveStreamDeepResearchSnapshot | null;
  startEvent: StreamEvent | null;
  /** search / title / notice — FIFO-capped. */
  midReplay: StreamEvent[];
  /** error / done pairs in order; never truncated from the front. */
  terminalTail: StreamEvent[];
  status: StreamTerminalStatus;
  error: string | null;
  startedAt: number;
  lastEventAt: number;
  subscribers: Set<(ev: StreamEvent) => void>;
  abort: AbortController;
  /** Cleared when entry is removed from map */
  removeTimer: ReturnType<typeof setTimeout> | null;
};

const entries = new Map<string, ActiveStreamEntry>();

const STALE_MS = 120_000;
const REMOVE_AFTER_END_MS = 30_000;
/** Yield to the event loop every N replayed events so Ollama I/O and other tabs keep making progress. */
const REPLAY_YIELD_EVERY = 32;

let cleanupInterval: ReturnType<typeof setInterval> | null = null;

function delayEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof setImmediate === "function") {
      setImmediate(resolve);
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function ensureCleanupInterval() {
  if (cleanupInterval) return;
  cleanupInterval = setInterval(() => {
    cleanupStaleStreams();
  }, 30_000);
}

function pushMidReplay(entry: ActiveStreamEntry, ev: StreamEvent): void {
  entry.midReplay.push(ev);
  while (entry.midReplay.length > DISCRETE_REPLAY_MAX) {
    entry.midReplay.shift();
  }
}

function pushTerminalTail(entry: ActiveStreamEntry, ev: StreamEvent): void {
  entry.terminalTail.push(ev);
  while (entry.terminalTail.length > TERMINAL_TAIL_MAX) {
    entry.terminalTail.shift();
  }
}

function cloneDrSnapshotForWire(
  dr: ActiveStreamDeepResearchSnapshot
): Record<string, unknown> {
  return JSON.parse(JSON.stringify(dr)) as Record<string, unknown>;
}

function appendReplayEvent(entry: ActiveStreamEntry, ev: StreamEvent): void {
  const t = ev.type;
  if (t === "start") {
    entry.startEvent = ev;
    return;
  }
  if (t === "error" || t === "done") {
    pushTerminalTail(entry, ev);
    return;
  }
  if (t === "search" || t === "title" || t === "notice") {
    pushMidReplay(entry, ev);
  }
}

export function hasActiveStream(chatId: string): boolean {
  const e = entries.get(chatId);
  return e !== undefined && e.status === "active";
}

export function getActiveStream(chatId: string): ActiveStreamEntry | undefined {
  return entries.get(chatId);
}

/** API contract: registry-backed snapshot while a job is active (GET /messages). */
export function getLiveJobSnapshot(chatId: string): LiveJobSnapshot | null {
  const e = entries.get(chatId);
  if (!e || e.status !== "active") return null;
  const deepResearchUi =
    e.kind === "dr_plan" || e.kind === "dr_execute"
      ? e.drMerged
        ? (JSON.parse(JSON.stringify(e.drMerged)) as ActiveStreamDeepResearchSnapshot)
        : null
      : null;
  return {
    kind: e.kind,
    model: e.model,
    assistantMessageId: e.assistantMessageId,
    phase: "active",
    fullThinking: e.thinking,
    fullContent: e.content,
    thinkingTokensPerSec: e.lastThinkingTokensPerSec,
    lastEventSeq: e.nextEventSeq,
    lastSearch: e.lastSearch ? { ...e.lastSearch } : null,
    lastSearchIntro: e.lastSearchIntro,
    thinkingBeforeSearch: e.thinkingBeforeSearch,
    deepResearchUi,
  };
}

export type RegisterStreamInput = {
  chatId: string;
  kind: StreamKind;
  model: string;
  assistantMessageId?: string | null;
};

export type RegisterStreamResult =
  | { ok: true; entry: ActiveStreamEntry }
  | { ok: false; reason: "stream_active" | "concurrent_limit" };

/** Active generations across all chats (entries may remain after `endStream` until removal timer fires). */
export function globalActiveStreamCount(): number {
  let n = 0;
  for (const e of entries.values()) {
    if (e.status === "active") n++;
  }
  return n;
}

/**
 * Register an active generation. When `maxGlobalActive` is set, the limit is enforced
 * atomically with registration (no await gap between check and insert).
 */
export function registerStream(
  input: RegisterStreamInput,
  options?: { maxGlobalActive?: number }
): RegisterStreamResult {
  const { chatId, kind, model } = input;
  const existing = entries.get(chatId);
  if (existing?.status === "active") {
    return { ok: false, reason: "stream_active" };
  }
  if (options?.maxGlobalActive != null) {
    const limit = clampConcurrentStreamsSetting(options.maxGlobalActive);
    if (globalActiveStreamCount() >= limit) {
      return { ok: false, reason: "concurrent_limit" };
    }
  }
  if (existing?.removeTimer) {
    clearTimeout(existing.removeTimer);
  }
  if (existing) {
    entries.delete(chatId);
  }

  const entry: ActiveStreamEntry = {
    chatId,
    assistantMessageId: input.assistantMessageId ?? null,
    kind,
    model: model.trim() || "Assistant",
    content: "",
    thinking: "",
    lastThinkingTokensPerSec: null,
    nextEventSeq: 0,
    lastSearch: null,
    lastSearchIntro: null,
    thinkingBeforeSearch: null,
    lastDeepResearch: null,
    drMerged: null,
    startEvent: null,
    midReplay: [],
    terminalTail: [],
    status: "active",
    error: null,
    startedAt: Date.now(),
    lastEventAt: Date.now(),
    subscribers: new Set(),
    abort: new AbortController(),
    removeTimer: null,
  };
  entries.set(chatId, entry);
  ensureCleanupInterval();
  return { ok: true, entry };
}

export function setStreamAssistantMessageId(chatId: string, id: string): void {
  const e = entries.get(chatId);
  if (e) e.assistantMessageId = id;
}

function applyEventToAccumulators(entry: ActiveStreamEntry, ev: StreamEvent): void {
  const t = ev.type;
  if (t === "delta" && typeof ev.fullContent === "string") {
    entry.content = ev.fullContent as string;
  }
  if (t === "thinking" && typeof ev.fullThinking === "string") {
    entry.thinking = ev.fullThinking as string;
    const tps = ev.thinkingTokensPerSec;
    if (typeof tps === "number" && Number.isFinite(tps) && tps >= 0) {
      entry.lastThinkingTokensPerSec = tps;
    }
  }
  if (t === "search" && ev.status !== "planning" && ev.status !== "prelude") {
    if (ev.status === "running") {
      if (!entry.thinkingBeforeSearch && entry.thinking.trim()) {
        entry.thinkingBeforeSearch = entry.thinking;
      }
      if (typeof ev.intro === "string" && ev.intro.trim()) {
        entry.lastSearchIntro = ev.intro.trim();
      }
    }
    entry.lastSearch = { ...ev };
  }
  if (t === "deepResearch") {
    entry.lastDeepResearch = { ...ev };
  }
}

export function emitStreamEvent(chatId: string, event: StreamEvent): void {
  const entry = entries.get(chatId);
  if (!entry) return;
  if (entry.status !== "active") return;

  entry.lastEventAt = Date.now();
  const seq = ++entry.nextEventSeq;
  const ev: StreamEvent = { ...event, seq };
  applyEventToAccumulators(entry, ev);

  const t = ev["type"];
  if (t === "deepResearch") {
    const p = deepResearchPayloadFromWire(ev as Record<string, unknown>);
    if (p && p.phase !== "live_snapshot") {
      entry.drMerged = mergeDeepResearchSseIntoState(entry.drMerged, p);
    }
  } else if (t !== "thinking" && t !== "delta") {
    appendReplayEvent(entry, ev);
  }

  for (const cb of entry.subscribers) {
    try {
      cb(ev);
    } catch {
      /* ignore subscriber errors */
    }
  }
}

function sseEncodeEventInternal(obj: Record<string, unknown>): string {
  return `data: ${JSON.stringify(obj)}\n\n`;
}

const SSE_HEADERS: Record<string, string> = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
};

export function sseEncodeEvent(obj: Record<string, unknown>): string {
  return sseEncodeEventInternal(obj);
}

function isTerminalType(t: unknown): boolean {
  return t === "done" || t === "error";
}

/**
 * SSE body: async replay (non-blocking) + live fan-out until `done` / `error`.
 * Subscribers are registered only after replay catches the current tail, so live emits never duplicate replay.
 */
export function createRegistrySseResponse(
  chatId: string,
  clientSignal: AbortSignal
): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const safeClose = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          /* ignore */
        }
      };

      const entry = entries.get(chatId);
      if (!entry || entry.status !== "active") {
        safeClose();
        return;
      }

      let unsubscribeLive: (() => void) | null = null;
      let sawTerminalReplay = false;
      let midCursor = 0;

      const enqueuePayload = (obj: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(sseEncodeEventInternal(obj)));
        } catch {
          /* backpressure / disconnect */
        }
      };

      const deliver = (ev: StreamEvent) => {
        enqueuePayload(ev as Record<string, unknown>);
      };

      const finishIfTerminal = (ev: StreamEvent) => {
        const t = ev.type;
        if (isTerminalType(t)) {
          sawTerminalReplay = true;
          unsubscribeLive?.();
          unsubscribeLive = null;
          safeClose();
        }
      };

      const liveHandler = (ev: StreamEvent) => {
        deliver(ev);
        finishIfTerminal(ev);
      };

      const run = async () => {
        try {
          const deliverBatch = async (list: StreamEvent[], from: number, to: number) => {
            let i = from;
            while (i < to) {
              const batchEnd = Math.min(i + REPLAY_YIELD_EVERY, to);
              while (i < batchEnd) {
                deliver(list[i]!);
                i++;
                if (sawTerminalReplay) return;
              }
              if (i < to) await delayEventLoop();
            }
          };

          if (entry.startEvent) {
            deliver(entry.startEvent);
            if (sawTerminalReplay) return;
          }

          await deliverBatch(entry.midReplay, 0, entry.midReplay.length);
          midCursor = entry.midReplay.length;
          if (sawTerminalReplay || entry.status !== "active") {
            safeClose();
            return;
          }

          const isDr = entry.kind === "dr_plan" || entry.kind === "dr_execute";
          if (isDr && entry.drMerged) {
            enqueuePayload({
              type: "deepResearch",
              phase: "live_snapshot",
              seq: entry.nextEventSeq,
              snapshot: cloneDrSnapshotForWire(entry.drMerged),
            });
          }

          if (entry.thinking.trim()) {
            enqueuePayload({
              type: "thinking",
              seq: entry.nextEventSeq,
              fullThinking: entry.thinking,
              ...(entry.lastThinkingTokensPerSec != null
                ? { thinkingTokensPerSec: entry.lastThinkingTokensPerSec }
                : {}),
            });
          }
          if (entry.content.length > 0) {
            enqueuePayload({
              type: "delta",
              seq: entry.nextEventSeq,
              fullContent: entry.content,
            });
          }

          if (entry.terminalTail.length > 0) {
            for (const ev of entry.terminalTail) {
              deliver(ev);
            }
            const last = entry.terminalTail[entry.terminalTail.length - 1]!;
            if (isTerminalType(last.type)) {
              sawTerminalReplay = true;
              safeClose();
              return;
            }
          }

          if (sawTerminalReplay || entry.status !== "active") {
            safeClose();
            return;
          }

          entry.subscribers.add(liveHandler);
          unsubscribeLive = () => {
            entry.subscribers.delete(liveHandler);
            unsubscribeLive = null;
          };

          while (midCursor < entry.midReplay.length) {
            const batchEnd = entry.midReplay.length;
            await deliverBatch(entry.midReplay, midCursor, batchEnd);
            midCursor = batchEnd;
            if (sawTerminalReplay) return;
            if (entry.status !== "active") {
              unsubscribeLive?.();
              safeClose();
              return;
            }
          }
        } catch {
          unsubscribeLive?.();
          safeClose();
        }
      };

      void run();

      const onAbort = () => {
        unsubscribeLive?.();
        safeClose();
      };
      clientSignal.addEventListener("abort", onAbort, { once: true });
    },
  });

  return new Response(body, { headers: SSE_HEADERS });
}

function trimEntryHeavyFields(entry: ActiveStreamEntry): void {
  entry.content = "";
  entry.thinking = "";
  entry.drMerged = null;
  entry.startEvent = null;
  entry.midReplay = [];
  entry.terminalTail = [];
  entry.lastSearch = null;
  entry.lastSearchIntro = null;
  entry.thinkingBeforeSearch = null;
  entry.lastDeepResearch = null;
}

export function endStream(
  chatId: string,
  status: Exclude<StreamTerminalStatus, "active">,
  errorMessage?: string | null
): void {
  const entry = entries.get(chatId);
  if (!entry) return;

  entry.status = status;
  entry.error = errorMessage ?? null;
  /** Workers emit `done` / `error` via emitStreamEvent before calling endStream. */
  entry.subscribers.clear();

  if (entry.removeTimer) {
    clearTimeout(entry.removeTimer);
  }
  entry.removeTimer = setTimeout(() => {
    const cur = entries.get(chatId);
    if (cur === entry) {
      trimEntryHeavyFields(entry);
      entries.delete(chatId);
    }
    entry.removeTimer = null;
  }, REMOVE_AFTER_END_MS);
}

export function cancelStream(chatId: string): boolean {
  const entry = entries.get(chatId);
  if (!entry || entry.status !== "active") return false;
  try {
    entry.abort.abort();
  } catch {
    /* ignore */
  }
  return true;
}

export function cleanupStaleStreams(): void {
  const now = Date.now();
  for (const [chatId, entry] of entries) {
    if (entry.status !== "active") continue;
    if (now - entry.lastEventAt < STALE_MS) continue;
    try {
      entry.abort.abort();
    } catch {
      /* ignore */
    }
    const msg = "Generation timed out (no progress). You can try again.";
    emitStreamEvent(chatId, { type: "error", message: msg });
    endStream(chatId, "failed", msg);
  }
}
