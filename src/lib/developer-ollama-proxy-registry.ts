import prisma from "@/lib/prisma";
import { parseOllamaChatDoneChunk } from "@/lib/ollama";

export type DeveloperProxyStatus = "queued" | "generating" | "completed" | "failed";

export type DeveloperProxyEntry = {
  id: string;
  startedAt: number;
  clientLabel: string;
  clientIp: string;
  userAgent: string;
  method: string;
  routePath: string;
  model: string | null;
  status: DeveloperProxyStatus;
  stream: boolean;
  tokensOut: number | null;
  promptTokens: number | null;
  error: string | null;
};

const inflight = new Map<string, DeveloperProxyEntry>();

/** Upstream `fetch` abort handles — admin cancel or `finishProxyRequest` cleanup. */
const upstreamAborts = new Map<string, AbortController>();

/** Set before aborting from admin so the proxy handler can record a clear failure reason. */
const adminCancelledIds = new Set<string>();

/** Debounce DB writes so streaming NDJSON does not hammer SQLite. */
const flushTimers = new Map<string, ReturnType<typeof setTimeout>>();
const FLUSH_MS = 250;

export function createProxyRequestId(): string {
  return crypto.randomUUID();
}

function mergeProxyEntry(id: string, patch: Partial<DeveloperProxyEntry>): void {
  const e = inflight.get(id);
  if (!e) return;
  Object.assign(e, patch);
}

export function updateProxyEntry(id: string, patch: Partial<DeveloperProxyEntry>): void {
  mergeProxyEntry(id, patch);
  scheduleActiveRowFlush(id);
}

function scheduleActiveRowFlush(id: string): void {
  const existing = flushTimers.get(id);
  if (existing) clearTimeout(existing);
  flushTimers.set(
    id,
    setTimeout(() => {
      flushTimers.delete(id);
      void flushActiveRowToDb(id);
    }, FLUSH_MS)
  );
}

function clearFlushTimer(id: string): void {
  const t = flushTimers.get(id);
  if (t) clearTimeout(t);
  flushTimers.delete(id);
}

async function flushActiveRowToDb(id: string): Promise<void> {
  const e = inflight.get(id);
  if (!e || e.status === "completed" || e.status === "failed") return;
  try {
    await prisma.developerOllamaProxyRequest.update({
      where: { id },
      data: {
        status: e.status,
        tokensOut: e.tokensOut,
        promptTokens: e.promptTokens,
        stream: e.stream,
        model: e.model,
      },
    });
  } catch (err) {
    console.error("[developer-proxy] active row flush failed", err);
  }
}

export function getProxyEntry(id: string): DeveloperProxyEntry | undefined {
  return inflight.get(id);
}

export function removeProxyEntry(id: string): void {
  inflight.delete(id);
}

export function registerUpstreamAbort(entryId: string, controller: AbortController): void {
  upstreamAborts.set(entryId, controller);
}

export function unregisterUpstreamAbort(entryId: string): void {
  upstreamAborts.delete(entryId);
}

export function hasLiveUpstreamAbort(entryId: string): boolean {
  return upstreamAborts.has(entryId);
}

/** Call immediately before aborting from the admin UI so the gateway maps AbortError to a clear message. */
export function markAdminProxyCancelled(entryId: string): void {
  adminCancelledIds.add(entryId);
}

export function takeAdminProxyCancelled(entryId: string): boolean {
  if (!adminCancelledIds.has(entryId)) return false;
  adminCancelledIds.delete(entryId);
  return true;
}

/** Returns true if a live upstream fetch was aborted (DB finalization happens in the gateway catch/finally). */
export function abortUpstreamForAdmin(entryId: string): boolean {
  const c = upstreamAborts.get(entryId);
  if (!c) return false;
  try {
    c.abort();
  } catch {
    /* ignore */
  }
  return true;
}

/**
 * Close a DB "active" row when there is no in-process upstream (e.g. stale row after restart or admin cancel
 * of a dead request).
 */
export async function forceFinalizeStaleProxyRow(
  entryId: string,
  errorMessage: string
): Promise<{ ok: boolean }> {
  clearFlushTimer(entryId);
  unregisterUpstreamAbort(entryId);
  removeProxyEntry(entryId);
  const row = await prisma.developerOllamaProxyRequest.findUnique({
    where: { id: entryId },
    select: { createdAt: true, endedAt: true },
  });
  if (!row || row.endedAt != null) return { ok: false };
  const endedAt = Date.now();
  const durationMs = Math.max(0, Math.round(endedAt - row.createdAt.getTime()));
  const updated = await prisma.developerOllamaProxyRequest.updateMany({
    where: { id: entryId, endedAt: null },
    data: {
      endedAt: new Date(endedAt),
      status: "failed",
      durationMs,
      error: errorMessage.slice(0, 4000),
    },
  });
  return { ok: updated.count > 0 };
}

/** @deprecated Prefer DB-backed active list in admin API (works across Next.js workers). */
export function snapshotInflight(): DeveloperProxyEntry[] {
  return [...inflight.values()].map((e) => ({ ...e }));
}

export async function registerProxyEntry(entry: DeveloperProxyEntry): Promise<void> {
  inflight.set(entry.id, { ...entry });
  try {
    await prisma.developerOllamaProxyRequest.create({
      data: {
        id: entry.id,
        createdAt: new Date(entry.startedAt),
        endedAt: null,
        clientIp: entry.clientIp,
        userAgent: entry.userAgent,
        method: entry.method,
        routePath: entry.routePath,
        model: entry.model,
        status: entry.status,
        stream: entry.stream,
        tokensOut: entry.tokensOut,
        promptTokens: entry.promptTokens,
        durationMs: null,
        error: null,
      },
    });
  } catch (err) {
    console.error("[developer-proxy] active row create failed", err);
  }
}

async function finishProxyRequestDbFallback(
  entryId: string,
  outcome: "completed" | "failed",
  error: string | null
): Promise<void> {
  try {
    const row = await prisma.developerOllamaProxyRequest.findUnique({ where: { id: entryId } });
    if (!row || row.endedAt != null) return;
    const endedAt = Date.now();
    const durationMs = Math.max(0, Math.round(endedAt - row.createdAt.getTime()));
    await prisma.developerOllamaProxyRequest.update({
      where: { id: entryId },
      data: {
        endedAt: new Date(endedAt),
        status: outcome,
        durationMs,
        error,
      },
    });
  } catch (err) {
    console.error("[developer-proxy] finalize row (memory miss) failed", err);
  }
}

export async function finishProxyRequest(
  entryId: string,
  outcome: "completed" | "failed",
  error: string | null
): Promise<void> {
  unregisterUpstreamAbort(entryId);
  adminCancelledIds.delete(entryId);
  clearFlushTimer(entryId);
  if (!inflight.has(entryId)) {
    await finishProxyRequestDbFallback(entryId, outcome, error);
    return;
  }
  mergeProxyEntry(entryId, { status: outcome, error });
  const snap = getProxyEntry(entryId);
  if (!snap) {
    await finishProxyRequestDbFallback(entryId, outcome, error);
    return;
  }
  const endedAt = Date.now();
  const durationMs = Math.max(0, Math.round(endedAt - snap.startedAt));
  const terminalStatus: "completed" | "failed" = outcome;
  try {
    await prisma.developerOllamaProxyRequest.upsert({
      where: { id: entryId },
      create: {
        id: entryId,
        createdAt: new Date(snap.startedAt),
        endedAt: new Date(endedAt),
        clientIp: snap.clientIp,
        userAgent: snap.userAgent,
        method: snap.method,
        routePath: snap.routePath,
        model: snap.model,
        status: terminalStatus,
        stream: snap.stream,
        tokensOut: snap.tokensOut,
        promptTokens: snap.promptTokens,
        durationMs,
        error: snap.error,
      },
      update: {
        endedAt: new Date(endedAt),
        status: terminalStatus,
        durationMs,
        tokensOut: snap.tokensOut,
        promptTokens: snap.promptTokens,
        error: snap.error,
        model: snap.model,
        stream: snap.stream,
      },
    });
  } catch (err) {
    console.error("[developer-proxy] finalize row failed", err);
  } finally {
    removeProxyEntry(entryId);
  }
}

export function parseNdjsonBufferLine(
  routePath: string,
  entryId: string,
  trimmedLine: string
): void {
  if (!trimmedLine) return;
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(trimmedLine) as Record<string, unknown>;
  } catch {
    return;
  }
  if (obj.done === true) {
    finalizeEntryFromDoneChunk(entryId, obj);
  }
  applyNdjsonLineToEntry(entryId, routePath, obj);
}

export function applyNdjsonLineToEntry(entryId: string, routePath: string, obj: Record<string, unknown>): void {
  const ec = obj.eval_count;
  if (typeof ec === "number" && Number.isFinite(ec)) {
    updateProxyEntry(entryId, { tokensOut: ec });
  }
  const pec = obj.prompt_eval_count;
  if (typeof pec === "number" && Number.isFinite(pec)) {
    updateProxyEntry(entryId, { promptTokens: pec });
  }
  const e = getProxyEntry(entryId);
  if (e && e.status === "queued" && ndjsonLineIndicatesGenerating(routePath, obj)) {
    updateProxyEntry(entryId, { status: "generating" });
  }
}

/** Observable NDJSON line indicates generation has started (narrow rules). */
export function ndjsonLineIndicatesGenerating(routePath: string, obj: Record<string, unknown>): boolean {
  const ec = obj.eval_count;
  if (typeof ec === "number" && ec > 0 && Number.isFinite(ec)) return true;
  const rp = routePath;
  if (rp.endsWith("/api/chat") || rp.includes("/api/chat")) {
    const msg = obj.message as { content?: string; thinking?: string } | undefined;
    if (msg && typeof msg.content === "string" && msg.content.length > 0) return true;
    if (msg && typeof msg.thinking === "string" && msg.thinking.length > 0) return true;
    if (typeof obj.thinking === "string" && obj.thinking.length > 0) return true;
  }
  if (rp.endsWith("/api/generate") || rp.includes("/api/generate")) {
    if (typeof obj.response === "string" && obj.response.length > 0) return true;
  }
  if (rp.includes("/api/embed")) {
    if (Array.isArray(obj.embedding) && obj.embedding.length > 0) return true;
  }
  return false;
}

export function finalizeEntryFromDoneChunk(entryId: string, chunk: Record<string, unknown>): void {
  const stats = parseOllamaChatDoneChunk(chunk);
  const e = getProxyEntry(entryId);
  if (!e) return;
  if (stats.evalCount != null) updateProxyEntry(entryId, { tokensOut: stats.evalCount });
  if (stats.promptEvalCount != null) updateProxyEntry(entryId, { promptTokens: stats.promptEvalCount });
}

/**
 * Wrap upstream NDJSON body: pass bytes through unchanged; update registry from lines.
 */
export function wrapNdjsonObservingStream(
  upstream: ReadableStream<Uint8Array>,
  routePath: string,
  entryId: string
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  let buffer = "";
  return upstream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        controller.enqueue(chunk);
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          parseNdjsonBufferLine(routePath, entryId, line.trim());
        }
      },
      flush() {
        if (buffer.trim()) {
          parseNdjsonBufferLine(routePath, entryId, buffer.trim());
        }
      },
    })
  );
}
