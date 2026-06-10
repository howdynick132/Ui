import type { User } from "@prisma/client";

const DEFAULT_OLLAMA = "http://127.0.0.1:11434";

const OLLAMA_KEEP_ALIVE_MIN_MINUTES = 5;
const OLLAMA_KEEP_ALIVE_MAX_MINUTES = 60;

/**
 * Maps admin "minutes loaded" (5–60) to Ollama `keep_alive` (e.g. `"15m"`).
 * Invalid or missing values clamp to the allowed range.
 */
export function ollamaKeepAliveFromAppConfigMinutes(minutes: number | null | undefined): string {
  const x = Math.floor(Number(minutes));
  const n = Number.isFinite(x) ? x : OLLAMA_KEEP_ALIVE_MIN_MINUTES;
  const clamped = Math.max(
    OLLAMA_KEEP_ALIVE_MIN_MINUTES,
    Math.min(OLLAMA_KEEP_ALIVE_MAX_MINUTES, n)
  );
  return `${clamped}m`;
}

/** Ollama may send cumulative or incremental stream tokens; merge safely. */
export function mergeStreamField(prev: string, next: string): string {
  if (!next) return prev;
  if (prev && next.startsWith(prev)) return next;
  return prev + next;
}

export function envOllamaBase(): string {
  const u = process.env.OLLAMA_BASE_URL?.trim();
  return u && u.length > 0 ? u.replace(/\/$/, "") : DEFAULT_OLLAMA;
}

/** Optional smaller/faster model used only for chat title suggestions (falls back to chat model). */
export function envTitleModelName(chatModel: string): string {
  const t = process.env.TITLE_MODEL?.trim();
  return t && t.length > 0 ? t : chatModel;
}

/** Smaller/faster model for background memory extraction (falls back to title model, then chat model). */
export function envMemoryExtractionModelName(chatModel: string): string {
  const m = process.env.MEMORY_MODEL?.trim();
  if (m) return m;
  return envTitleModelName(chatModel);
}

/** Resolved Ollama HTTP base URL (environment / server default only). */
export function effectiveOllamaBase(_user: User | null): string {
  void _user;
  return envOllamaBase();
}

export type OllamaModelRow = {
  name: string;
  parameterSize?: string;
  /** From Ollama POST /api/show `capabilities` (e.g. completion, tools, thinking). */
  capabilities?: string[];
};

/** Uncached fetch of model capabilities (Ollama 0.13+). */
export async function fetchOllamaModelShowCapabilities(baseUrl: string, model: string): Promise<string[]> {
  const root = baseUrl.replace(/\/$/, "");
  const m = model.trim();
  if (!m) return [];
  try {
    const res = await fetch(`${root}/api/show`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: m }),
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { capabilities?: unknown };
    const c = data.capabilities;
    if (!Array.isArray(c)) return [];
    return c.filter((x): x is string => typeof x === "string" && x.length > 0);
  } catch {
    return [];
  }
}

const showCapsCache = new Map<string, { v: string[]; t: number }>();
const SHOW_CAPS_TTL_MS = 6 * 60 * 1000;

export async function fetchOllamaModelShowCapabilitiesCached(baseUrl: string, model: string): Promise<string[]> {
  const root = baseUrl.replace(/\/$/, "");
  const m = model.trim();
  if (!m) return [];
  const key = `${root}\n${m}`;
  const now = Date.now();
  const hit = showCapsCache.get(key);
  if (hit && now - hit.t < SHOW_CAPS_TTL_MS) return hit.v;
  const v = await fetchOllamaModelShowCapabilities(root, m);
  showCapsCache.set(key, { v, t: now });
  return v;
}

/** Tags list + parallel `/api/show` per model (cached); chunked to avoid overloading Ollama. */
export async function fetchOllamaModelCatalogWithCapabilities(baseUrl: string): Promise<OllamaModelRow[]> {
  const rows = await fetchOllamaModelCatalog(baseUrl);
  if (rows.length === 0) return rows;
  const CHUNK = 6;
  const out: OllamaModelRow[] = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const capsList = await Promise.all(chunk.map((r) => fetchOllamaModelShowCapabilitiesCached(baseUrl, r.name)));
    for (let j = 0; j < chunk.length; j++) {
      const caps = capsList[j];
      out.push(caps.length > 0 ? { ...chunk[j], capabilities: caps } : chunk[j]);
    }
  }
  return out;
}

export async function fetchOllamaModelCatalog(baseUrl: string): Promise<OllamaModelRow[]> {
  const res = await fetch(`${baseUrl}/api/tags`, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Ollama returned ${res.status}`);
  }
  const data = (await res.json()) as {
    models?: { name: string; details?: { parameter_size?: string } }[];
  };
  const rows = (data.models ?? [])
    .map((m) => ({
      name: m.name,
      parameterSize: m.details?.parameter_size,
    }))
    .filter((m) => m.name);
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return rows;
}

/** @deprecated use fetchOllamaModelCatalog */
export async function fetchOllamaModels(baseUrl: string): Promise<string[]> {
  const rows = await fetchOllamaModelCatalog(baseUrl);
  return rows.map((r) => r.name);
}

/** Model names currently resident in memory (Ollama /api/ps). */
export async function fetchOllamaLoadedModelNames(baseUrl: string): Promise<string[]> {
  try {
    const res = await fetch(`${baseUrl}/api/ps`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      models?: { model?: string; name?: string }[];
    };
    const names = (data.models ?? [])
      .map((m) => m.model ?? m.name)
      .filter((x): x is string => typeof x === "string" && x.length > 0);
    return names;
  } catch {
    return [];
  }
}

export function modelLooksLoaded(loaded: string[], want: string): boolean {
  const w = want.trim();
  if (!w) return false;
  return loaded.some((n) => n === w || n.startsWith(`${w}:`) || w.startsWith(`${n}:`));
}

/** Match a row from GET /api/ps `models` to the requested model tag (same rules as loaded-name checks). */
export function psModelRowMatchesModel(rowModel: string | undefined, rowName: string | undefined, want: string): boolean {
  const keys = [rowModel, rowName].filter((x): x is string => typeof x === "string" && x.length > 0);
  if (keys.length === 0) return false;
  const w = want.trim();
  return keys.some((n) => modelLooksLoaded([n], w));
}

export type OllamaPsModelMemory = { total: number; vram: number; ram: number };

/** Memory fields for a loaded model from Ollama GET /api/ps (bytes). */
export async function fetchOllamaPsModelMemory(
  baseUrl: string,
  model: string,
  init?: { signal?: AbortSignal }
): Promise<OllamaPsModelMemory | null> {
  const root = baseUrl.replace(/\/$/, "");
  const m = model.trim();
  if (!m) return null;
  try {
    const res = await fetch(`${root}/api/ps`, {
      cache: "no-store",
      signal: init?.signal ?? AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      models?: { model?: string; name?: string; size?: number; size_vram?: number }[];
    };
    for (const row of data.models ?? []) {
      if (!psModelRowMatchesModel(row.model, row.name, m)) continue;
      const reportedSize = typeof row.size === "number" && Number.isFinite(row.size) ? row.size : 0;
      const sizeVram =
        typeof row.size_vram === "number" && Number.isFinite(row.size_vram) ? row.size_vram : 0;
      const total = reportedSize > 0 ? reportedSize : sizeVram;
      const vram = total > 0 ? Math.min(sizeVram, total) : sizeVram;
      const ram = Math.max(0, total - vram);
      if (total <= 0 && vram <= 0) return null;
      return { total: total > 0 ? total : vram, vram, ram };
    }
    return null;
  } catch {
    return null;
  }
}

/** One minimal non-streaming /api/chat (used for calibration probes). */
export async function ollamaMinimalChatNonStream(
  baseUrl: string,
  model: string,
  init: { numCtx: number; signal?: AbortSignal; keepAlive?: string | number }
): Promise<Response> {
  const root = baseUrl.replace(/\/$/, "");
  const m = model.trim();
  const numCtx = Math.max(32, Math.floor(init.numCtx));
  return fetch(`${root}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: m,
      stream: false,
      messages: [{ role: "user", content: "." }],
      options: { temperature: 0, num_predict: 1, num_ctx: numCtx },
      keep_alive: init.keepAlive ?? "5m",
    }),
    signal: init.signal,
  });
}

/** True if /api/ps reports the model in memory. */
export async function isOllamaModelLoaded(baseUrl: string, model: string): Promise<boolean> {
  const root = baseUrl.replace(/\/$/, "");
  const m = model.trim();
  if (!m) return false;
  try {
    const loaded = await fetchOllamaLoadedModelNames(root);
    return modelLooksLoaded(loaded, m);
  } catch {
    return false;
  }
}

/**
 * Like {@link ensureOllamaModelReady} but throws if the model is still not loaded afterward.
 */
export async function ensureOllamaModelReadyOrThrow(
  baseUrl: string,
  model: string,
  init?: { numCtx?: number; signal?: AbortSignal; keepAlive?: string | number }
): Promise<void> {
  await ensureOllamaModelReady(baseUrl, model, init);
  const ok = await isOllamaModelLoaded(baseUrl, model);
  if (!ok) {
    throw new Error("Ollama did not load the model");
  }
}

export type OllamaChatRequestOptions = {
  num_ctx?: number;
  temperature?: number;
  num_predict?: number;
};

/**
 * Load the chat model into memory before follow-up calls (e.g. web search query generation).
 * Skips work if /api/ps already lists the model; otherwise one minimal non-streaming /api/chat.
 */
export async function ensureOllamaModelReady(
  baseUrl: string,
  model: string,
  init?: { numCtx?: number; signal?: AbortSignal; keepAlive?: string | number }
): Promise<void> {
  const root = baseUrl.replace(/\/$/, "");
  const m = model.trim();
  if (!m) return;

  try {
    const loaded = await fetchOllamaLoadedModelNames(root);
    if (modelLooksLoaded(loaded, m)) return;
  } catch {
    /* attempt warmup */
  }

  const options: Record<string, unknown> = { temperature: 0, num_predict: 1 };
  if (init?.numCtx != null && Number.isFinite(init.numCtx)) {
    options.num_ctx = Math.max(256, Math.floor(init.numCtx));
  }

  try {
    const res = await fetch(`${root}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: m,
        stream: false,
        messages: [{ role: "user", content: "." }],
        options,
        keep_alive: init?.keepAlive ?? "5m",
      }),
      signal: init?.signal ?? AbortSignal.timeout(300_000),
    });
    await res.json().catch(() => null);
  } catch {
    /* non-fatal — main chat may still work */
  }
}

export async function ollamaDeleteModel(baseUrl: string, name: string): Promise<Response> {
  return fetch(`${baseUrl}/api/delete`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

/** Stream model pull progress from Ollama (JSON lines). */
export async function ollamaPullStream(
  baseUrl: string,
  name: string,
  init?: { signal?: AbortSignal }
): Promise<Response> {
  return fetch(`${baseUrl}/api/pull`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: name.trim(), stream: true }),
    signal: init?.signal,
  });
}

export type ChatMessage = { role: "user" | "assistant" | "system"; content: string };

export type OllamaToolCall = {
  function: {
    name: string;
    arguments: Record<string, unknown>;
  };
};

export type OllamaToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, unknown>;
      required?: string[];
    };
  };
};

/** Last user turn may include images for multimodal models */
export type OllamaChatMessage =
  | ChatMessage
  | (ChatMessage & { images?: string[] })
  | {
      role: "assistant";
      content: string;
      thinking?: string;
      tool_calls?: OllamaToolCall[];
    }
  | {
      role: "tool";
      content: string;
      tool_name?: string;
    };

export type OllamaChatStreamRoundResult = {
  content: string;
  thinking: string;
  toolCalls: OllamaToolCall[];
  stats: OllamaStreamDoneStats;
  halted: boolean;
  streamError: string | null;
};

export async function ollamaChatStream(
  baseUrl: string,
  model: string,
  messages: OllamaChatMessage[],
  options?: {
    keepAlive?: string;
    signal?: AbortSignal;
    ollamaOptions?: OllamaChatRequestOptions;
    tools?: OllamaToolDefinition[];
    /** When false, disables extended thinking on supported models (e.g. follow-up after tool results). */
    think?: boolean | "low";
  }
): Promise<Response> {
  const body: Record<string, unknown> = {
    model,
    messages,
    stream: true,
    keep_alive: options?.keepAlive ?? "5m",
  };
  const oo = options?.ollamaOptions;
  if (oo && Object.keys(oo).length > 0) {
    body.options = { ...oo };
  }
  if (options?.tools?.length) {
    body.tools = options.tools;
  }
  if (options?.think === false) {
    body.think = false;
  } else if (options?.think === "low") {
    body.think = "low";
  } else if (options?.think === true) {
    body.think = true;
  }
  return fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: options?.signal,
  });
}

/** Single non-streaming chat completion (e.g. web-search answer fallback). */
export async function ollamaChatOnce(
  baseUrl: string,
  model: string,
  messages: OllamaChatMessage[],
  options?: {
    keepAlive?: string;
    signal?: AbortSignal;
    ollamaOptions?: OllamaChatRequestOptions;
    numPredict?: number;
  }
): Promise<{ content: string; thinking: string }> {
  const empty = { content: "", thinking: "" };
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      messages,
      keep_alive: options?.keepAlive ?? "5m",
      options: {
        temperature: 0.4,
        num_predict: options?.numPredict ?? 1024,
        ...(options?.ollamaOptions ?? {}),
      },
    }),
    signal: options?.signal,
  });
  if (!res.ok) return empty;
  const data = (await res.json()) as {
    message?: { content?: string; thinking?: string };
    response?: string;
    thinking?: string;
  };
  const msg = data.message;
  const content =
    (typeof msg?.content === "string" ? msg.content.trim() : "") ||
    (typeof data.response === "string" ? data.response.trim() : "");
  const thinking =
    (typeof msg?.thinking === "string" ? msg.thinking.trim() : "") ||
    (typeof data.thinking === "string" ? data.thinking.trim() : "");
  return { content, thinking };
}

function dedupeToolCalls(calls: OllamaToolCall[]): OllamaToolCall[] {
  const seen = new Set<string>();
  const out: OllamaToolCall[] = [];
  for (const tc of calls) {
    const key = `${tc.function.name}:${JSON.stringify(tc.function.arguments)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tc);
  }
  return out;
}

function parseToolCallsFromChunk(msg: unknown): OllamaToolCall[] {
  if (!msg || typeof msg !== "object") return [];
  const raw = (msg as { tool_calls?: unknown }).tool_calls;
  if (!Array.isArray(raw)) return [];
  const out: OllamaToolCall[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const fn = (item as { function?: unknown }).function;
    if (!fn || typeof fn !== "object") continue;
    const name = (fn as { name?: unknown }).name;
    const args = (fn as { arguments?: unknown }).arguments;
    if (typeof name !== "string" || !name.trim()) continue;
    const argumentsObj =
      args && typeof args === "object" && !Array.isArray(args)
        ? (args as Record<string, unknown>)
        : {};
    out.push({ function: { name: name.trim(), arguments: argumentsObj } });
  }
  return out;
}

/**
 * Consume one Ollama chat stream round, invoking callbacks for thinking/content deltas.
 * Accumulates tool_calls across chunks (Ollama delivers parsed tool calls per chunk).
 */
export async function consumeOllamaChatStream(
  body: ReadableStream<Uint8Array>,
  opts: {
    signal: AbortSignal;
    onThinkingDelta?: (fullThinking: string, thinkingTokensPerSec: number | null) => void;
    onContentDelta?: (fullContent: string) => void;
    mergeStreamField: (prev: string, delta: string) => string;
    repetitionEnabled?: boolean;
    thinkRep?: { feed: (delta: string) => boolean };
    contentRep?: { feed: (delta: string) => boolean };
    onRepetitionHalt?: (channel: "thinking" | "content") => void;
    detectTailTripletRepeat?: (text: string) => boolean;
    thinkingRate?: { onEmit: (len: number, now: number, evalCount: number | null) => number | null };
    repetitionTailCheckInterval?: number;
  }
): Promise<OllamaChatStreamRoundResult> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let thinking = "";
  let toolCalls: OllamaToolCall[] = [];
  let stats: OllamaStreamDoneStats = {};
  let halted = false;
  let streamError: string | null = null;
  let lastThinkTailAt = 0;
  let lastContentTailAt = 0;
  const tailInterval = opts.repetitionTailCheckInterval ?? 400;

  function processChunk(trimmed: string) {
    if (halted) return;
    let chunk: Record<string, unknown>;
    try {
      chunk = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }
    const msg = chunk.message;
    const cDelta =
      msg && typeof msg === "object" && typeof (msg as { content?: unknown }).content === "string"
        ? ((msg as { content: string }).content ?? "")
        : "";
    const tRaw =
      (msg && typeof msg === "object" ? (msg as { thinking?: unknown }).thinking : undefined) ??
      chunk.thinking ??
      "";
    const tDelta = typeof tRaw === "string" ? tRaw : "";

    const chunkToolCalls = parseToolCallsFromChunk(msg);
    if (chunkToolCalls.length) {
      toolCalls = dedupeToolCalls([...toolCalls, ...chunkToolCalls]);
    }

    if (chunk.done === true) {
      stats = { ...stats, ...parseOllamaChatDoneChunk(chunk) };
    }

    if (tDelta) {
      thinking = opts.mergeStreamField(thinking, tDelta);
      if (opts.repetitionEnabled && opts.thinkRep?.feed(tDelta)) {
        halted = true;
        opts.onRepetitionHalt?.("thinking");
        return;
      }
      if (
        opts.repetitionEnabled &&
        opts.detectTailTripletRepeat &&
        thinking.length >= lastThinkTailAt + tailInterval
      ) {
        lastThinkTailAt = thinking.length;
        if (opts.detectTailTripletRepeat(thinking)) {
          halted = true;
          opts.onRepetitionHalt?.("thinking");
          return;
        }
      }
      const evalCount =
        typeof chunk.eval_count === "number" && Number.isFinite(chunk.eval_count)
          ? chunk.eval_count
          : null;
      const thinkingTokensPerSec = opts.thinkingRate?.onEmit(thinking.length, Date.now(), evalCount) ?? null;
      opts.onThinkingDelta?.(thinking, thinkingTokensPerSec);
    }
    if (cDelta) {
      content = opts.mergeStreamField(content, cDelta);
      if (opts.repetitionEnabled && opts.contentRep?.feed(cDelta)) {
        halted = true;
        opts.onRepetitionHalt?.("content");
        return;
      }
      if (
        opts.repetitionEnabled &&
        opts.detectTailTripletRepeat &&
        content.length >= lastContentTailAt + tailInterval
      ) {
        lastContentTailAt = content.length;
        if (opts.detectTailTripletRepeat(content)) {
          halted = true;
          opts.onRepetitionHalt?.("content");
          return;
        }
      }
      opts.onContentDelta?.(content);
    }
  }

  try {
    while (true) {
      if (opts.signal.aborted) {
        try {
          await reader.cancel();
        } catch {
          /* ignore */
        }
        break;
      }
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        processChunk(trimmed);
        if (halted) break;
      }
      if (halted) break;
    }
    if (buffer.trim() && !halted) {
      processChunk(buffer.trim());
    }
  } catch (e) {
    streamError = e instanceof Error ? e.message : "Stream error";
    try {
      await reader.cancel();
    } catch {
      /* ignore */
    }
  }

  if (halted) {
    try {
      await reader.cancel();
    } catch {
      /* ignore */
    }
  }

  return { content, thinking, toolCalls, stats, halted, streamError };
}

/** Ask Ollama to unload a model from memory (best-effort). */
export async function ollamaUnloadModel(baseUrl: string, model: string): Promise<Response> {
  return fetch(`${baseUrl}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      prompt: "",
      keep_alive: 0,
    }),
  });
}

export type OllamaStreamDoneStats = {
  promptEvalCount?: number;
  evalCount?: number;
  evalDurationNs?: number;
  totalDurationNs?: number;
  loadDurationNs?: number;
  tokensPerSec?: number;
};

/** Pull numeric stats from a streaming /api/chat final chunk (Ollama uses snake_case). */
export function parseOllamaChatDoneChunk(chunk: Record<string, unknown>): OllamaStreamDoneStats {
  const promptEvalCount = typeof chunk.prompt_eval_count === "number" ? chunk.prompt_eval_count : undefined;
  const evalCount = typeof chunk.eval_count === "number" ? chunk.eval_count : undefined;
  const evalDuration =
    typeof chunk.eval_duration === "number" ? chunk.eval_duration : undefined;
  const totalDuration =
    typeof chunk.total_duration === "number" ? chunk.total_duration : undefined;
  const loadDuration =
    typeof chunk.load_duration === "number" ? chunk.load_duration : undefined;
  let tokensPerSec: number | undefined;
  if (evalCount != null && evalDuration != null && evalDuration > 0) {
    tokensPerSec = evalCount / (evalDuration / 1e9);
  }
  return {
    promptEvalCount,
    evalCount,
    evalDurationNs: evalDuration,
    totalDurationNs: totalDuration,
    loadDurationNs: loadDuration,
    tokensPerSec,
  };
}

/**
 * Single-token labels that usually come from reasoning channels / JSON noise, not real chat topics.
 * Multi-word titles are not matched here (e.g. "thought experiment" stays allowed).
 */
const META_SIDEBAR_TITLE_BLOCKLIST = new Set(
  [
    "thought",
    "thinking",
    "reasoning",
    "reason",
    "response",
    "answer",
    "assistant",
    "analysis",
    "reflection",
    "conclusion",
    "overview",
    "summary",
    "message",
    "messages",
    "content",
    "search",
    "query",
    "queries",
    "result",
    "results",
    "output",
    "input",
    "inputs",
    "delta",
    "deltas",
    "stream",
    "streaming",
    "loading",
    "waiting",
    "processing",
    "json",
    "object",
    "schema",
    "title",
    "label",
    "topic",
    "chat",
    "folder",
    "model",
    "user",
    "system",
    "prompt",
    "instruction",
    "instructions",
    "context",
    "process",
    "section",
    "reply",
    "draft",
    "error",
    "none",
    "null",
    "undefined",
    "ok",
    "yes",
    "no",
    "done",
    "help",
    "hi",
    "hey",
    "hello",
    "thanks",
    "thank",
    "thx",
    "note",
    "notes",
    "part",
  ].map((w) => w.toLowerCase())
);

/** True when the suggested sidebar title is a generic model/reasoning token, not a topic label. */
export function isEchoMetaChatTitle(s: string): boolean {
  let t = s
    .trim()
    .replace(/^\*+|\*+$/g, "")
    .replace(/^["'“”`]+|["'“”`]+$/g, "")
    .trim();
  t = t.replace(/[.…:!?,]+$/u, "").trim();
  if (!t) return false;
  const squish = t.toLowerCase().replace(/\s+/g, " ").trim();
  if (!squish) return false;
  if (!squish.includes(" ")) {
    if (META_SIDEBAR_TITLE_BLOCKLIST.has(squish)) return true;
    if (squish.length <= 2 && /^[a-z0-9]+$/i.test(squish)) return true;
  }
  return false;
}

/** True when the model echoed instructions instead of a real title (avoid substring false positives like "no quotes"). */
export function isUnusableChatTitle(s: string): boolean {
  const trimmed = s.trim();
  if (trimmed.length < 2 || trimmed.length > 120) return true;
  if (isEchoMetaChatTitle(trimmed)) return true;
  const t = trimmed.toLowerCase();

  // Angle-bracket placeholders copied from JSON/schema hints, e.g. <short sidebar topic 3-7 words>
  if (/^<[^>]{2,140}>$/i.test(trimmed)) {
    const inner = trimmed.slice(1, -1).toLowerCase();
    if (
      inner.includes("sidebar") ||
      /\d+\s*[-–]\s*\d+\s*words?/.test(inner) ||
      /short\s+sidebar\s+topic/.test(inner)
    ) {
      return true;
    }
  }

  if (/\bshort\s+sidebar\s+topic\b/i.test(t)) return true;
  if (/\b\d+\s*[-–]\s*\d+\s+words?\b/i.test(t) && /\b(sidebar|folder|topic\s+label)\b/i.test(t)) {
    return true;
  }

  const bad =
    /max\s*\d+\s*words|reply with only|you name chat|suggest a title for this chat|we need to output|we need to produce|^\s*title\s*:|^output one line|<short\s+sidebar|sidebar\s+topic\s+\d+\s*[-–]\s*\d+/i;
  if (bad.test(t)) return true;
  if (t.startsWith("we need to ") || t.startsWith("the user says")) return true;
  if (/^the user (just |only )?said\b/i.test(t)) return true;
  if (/^user says\b/i.test(t)) return true;
  if (/\baccording to (the )?dev\b/i.test(t)) return true;
  if (/\bif user only greets\b/i.test(t)) return true;
  if (/\breply exactly\b/i.test(t)) return true;
  if (/folder name\?/i.test(t) || /\bso folder name\b/i.test(t)) return true;
  if (/\bwait:\s*the\b/i.test(t) || /\bthe instru(ct|ments?)\b/i.test(t)) return true;
  if (/\boptional context\b/i.test(t) && /\bassistant reply\b/i.test(t)) return true;
  return false;
}

/** Line looks like model reasoning / prompt echo, not a folder title. */
function lineLooksLikeReasoningOrEcho(line: string): boolean {
  if (isEchoMetaChatTitle(line)) return true;
  const s = line.trim().toLowerCase();
  if (s.length < 4) return true;
  if (
    /\baccording to (the )?dev\b/.test(s) ||
    /\bif user only greets\b/.test(s) ||
    /\breply exactly\b/.test(s) ||
    /folder name\?/.test(s) ||
    /\bso folder name\b/.test(s) ||
    /\bwait:\s*the\b/.test(s) ||
    /\bthe instru(ct|ments?)\b/.test(s)
  ) {
    return true;
  }
  if (
    /^(we need to|we should|the user says|the user just|the user only|user says|let's |first,|to answer|looking at|i'll |i will |they asked|according to|in order to|to summarize|return only|output only|here is|i think|the message is|based on)/i.test(
      s
    )
  ) {
    return true;
  }
  if (
    /\buser (wrote|says|message)\b|answer \(label|folder name:|json object\b/i.test(s)
  )
    return true;
  return false;
}

/** Obvious short intents — use deterministic sidebar labels (skip title model). */
export function titleSemanticFallbackFromUserExcerpt(excerpt: string): string | null {
  const line = excerpt.trim().split(/\r?\n/)[0]?.trim() ?? "";
  const squish = line.replace(/\s+/g, " ").trim();
  if (!squish) return null;
  if (/^describe the attached image/i.test(squish)) return "Image or file question";
  if (
    /^(hi+|hello|hey|howdy|greetings|good\s+(morning|afternoon|evening|day)|yo|sup)\b[!?.…,]*$/i.test(
      squish
    )
  ) {
    return "Friendly greeting";
  }
  if (/^(thanks?|thank you|thx)\b[!?.…,]*$/i.test(squish)) return "Thanks";
  return null;
}

/** Last resort title from user text; never paste model instruction / reasoning. */
export function titleFallbackFromUserExcerpt(excerpt: string): string {
  const line = excerpt.trim().split(/\r?\n/)[0]?.trim() ?? "";
  const squish = line.replace(/\s+/g, " ");
  if (!squish) return "New chat";
  const lower = squish.toLowerCase();
  if (
    /\b(according to (the )?dev|if user only greets|reply exactly)\b/i.test(squish) ||
    (/\buser says\b/.test(lower) && /\b(according|reply exactly|folder name)\b/.test(lower)) ||
    /folder name\?/i.test(squish)
  ) {
    return "New chat";
  }
  if (squish.length >= 48 && lineLooksLikeReasoningOrEcho(squish)) return "New chat";
  return squish.length > 80 ? `${squish.slice(0, 77)}…` : squish;
}

/**
 * Best-effort title string from Ollama JSON for /api/chat and /api/generate.
 * Handles reasoning models (content vs thinking vs response) and plain models.
 */
export function extractTitleCompletionText(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const o = data as Record<string, unknown>;

  const harvestFromBlob = (text: string): string => {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    for (let i = lines.length - 1; i >= 0; i--) {
      const L = lines[i];
      if (L.length < 2 || L.length > 120) continue;
      if (lineLooksLikeReasoningOrEcho(L)) continue;
      if (/^[{[\]]/.test(L)) continue;
      return L;
    }
    return "";
  };

  const msg = o.message;
  if (msg && typeof msg === "object") {
    const m = msg as Record<string, unknown>;
    const content = typeof m.content === "string" ? m.content.trim() : "";
    const thinking = typeof m.thinking === "string" ? m.thinking.trim() : "";

    if (content) {
      const firstLine = content.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() ?? "";
      if (
        firstLine &&
        !lineLooksLikeReasoningOrEcho(firstLine) &&
        firstLine.length <= 120
      ) {
        return firstLine;
      }
      const fromContent = harvestFromBlob(content);
      if (fromContent) return fromContent;
    }
    if (thinking) {
      const fromThink = harvestFromBlob(thinking);
      if (fromThink) return fromThink;
      const pl = pickShortLineFromThinking(thinking);
      if (pl && !lineLooksLikeReasoningOrEcho(pl)) return pl;
    }
    if (content) {
      const fl = content.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() ?? "";
      if (fl && !lineLooksLikeReasoningOrEcho(fl)) return fl;
    }
  }

  const response = typeof o.response === "string" ? o.response.trim() : "";
  const topThink = typeof o.thinking === "string" ? o.thinking.trim() : "";
  if (response) {
    const firstLine = response.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() ?? "";
    if (
      firstLine &&
      !lineLooksLikeReasoningOrEcho(firstLine) &&
      firstLine.length <= 120
    ) {
      return firstLine;
    }
    const fromR = harvestFromBlob(response);
    if (fromR) return fromR;
  }
  if (topThink) {
    const fromT = harvestFromBlob(topThink);
    if (fromT) return fromT;
    const pt = pickShortLineFromThinking(topThink);
    if (pt && !lineLooksLikeReasoningOrEcho(pt)) return pt;
  }
  if (response) {
    const fl = response.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() ?? "";
    if (fl && !lineLooksLikeReasoningOrEcho(fl)) return fl;
  }
  const fallback = extractOllamaCompletionText(data).trim();
  if (!fallback) return "";
  const firstLine = fallback.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() ?? "";
  if (firstLine && !lineLooksLikeReasoningOrEcho(firstLine)) return firstLine;
  return "";
}

/** Try first line, last line, then scan — picks first passing title filters. */
function finalizeTitleFromRaw(raw: string, userFirstLine: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const order: string[] = [];
  if (lines.length > 0) {
    order.push(lines[0]);
    order.push(lines[lines.length - 1]);
    for (let i = lines.length - 2; i >= 1; i--) order.push(lines[i]);
  } else {
    order.push(trimmed);
  }
  const seen = new Set<string>();
  for (const seg of order) {
    const cleaned = normalizeTitleCandidate(seg);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    if (!titleRejectReason(cleaned, userFirstLine)) return cleaned;
  }
  return null;
}

function normalizeTitleCandidate(raw: string): string {
  let line = raw.split(/\r?\n/)[0]?.trim() ?? "";
  line = line.replace(/^Title\s*:\s*/i, "").trim();
  line = line
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .replace(/\s+/g, " ")
    .replace(/\.*$/, "")
    .trim();
  return line.slice(0, 120);
}

/** True if the title is essentially the user's first line (not a paraphrase). */
export function titleLooksLikeRawUserMessage(title: string, userFirstLine: string): boolean {
  const t = title.trim().toLowerCase().replace(/\s+/g, " ");
  const u = (userFirstLine.trim().split(/\r?\n/)[0] ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (u.length < 8) return false;
  if (t === u) return true;
  if (t.length >= u.length * 0.92 && u.startsWith(t.slice(0, Math.max(1, Math.floor(u.length * 0.88))))) {
    return true;
  }
  return false;
}

/**
 * Pull visible completion from Ollama non-stream JSON. Reasoning models often leave
 * `response`/`content` empty and put the short answer in `thinking`.
 */
export function extractOllamaCompletionText(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const o = data as Record<string, unknown>;

  if (typeof o.response === "string" && o.response.trim()) {
    return o.response.trim();
  }

  const msg = o.message;
  if (msg && typeof msg === "object") {
    const m = msg as Record<string, unknown>;
    const c = typeof m.content === "string" ? m.content.trim() : "";
    if (c) return c;
    const th = typeof m.thinking === "string" ? m.thinking.trim() : "";
    if (th) return pickShortLineFromThinking(th);
  }

  const topThink = typeof o.thinking === "string" ? o.thinking.trim() : "";
  if (topThink) return pickShortLineFromThinking(topThink);

  return "";
}

/** Prefer the last reasonably short line (often the label after a reasoning block). */
function pickShortLineFromThinking(thinking: string): string {
  const lines = thinking
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return thinking.trim();
  for (let i = lines.length - 1; i >= 0; i--) {
    const L = lines[i];
    if (L.length > 120 || L.length < 2) continue;
    if (!lineLooksLikeReasoningOrEcho(L)) return L;
  }
  const shortLines = lines.filter((l) => l.length <= 140);
  const pool = shortLines.length > 0 ? shortLines : lines;
  return pool[pool.length - 1] ?? thinking.trim();
}

/** Non-null string = rejected; null = acceptable title. Used by finalize + diagnostics logging. */
function titleRejectReason(cleaned: string, userFirstLine: string): string | null {
  if (!cleaned) return "empty_after_normalize";
  if (isUnusableChatTitle(cleaned)) return "unusable_chat_title";
  if (titleLooksLikeRawUserMessage(cleaned, userFirstLine)) return "looks_like_user_message";
  return null;
}

function logChatTitle(phase: string, detail: Record<string, unknown>) {
  console.info("[chat-title]", phase, detail);
}

/**
 * Short chat topic from the user's first message (assistant text is optional context only).
 * Uses TITLE_MODEL when set. Works with reasoning models (think levels + content/thinking split) and plain models.
 */
export async function ollamaSuggestChatTitle(
  baseUrl: string,
  model: string,
  userExcerpt: string,
  assistantExcerpt: string,
  init?: { numCtx?: number; signal?: AbortSignal; keepAlive?: string | number }
): Promise<string | null> {
  const m = envTitleModelName(model);
  const titleNumCtx =
    init?.numCtx != null && Number.isFinite(init.numCtx) ? Math.floor(init.numCtx) : undefined;
  const titleSignal = init?.signal;
  const keepAlive = init?.keepAlive ?? "5m";
  const u = userExcerpt.trim().slice(0, 1200);
  const a = assistantExcerpt.trim().slice(0, 350);
  const userFirstLine = (u.split(/\r?\n/)[0] ?? u).trim();

  logChatTitle("start", {
    titleModel: m,
    chatModel: model,
    ollamaBaseHost: (() => {
      try {
        return new URL(baseUrl).host;
      } catch {
        return "(invalid base url)";
      }
    })(),
    userExcerptLen: u.length,
    userFirstLinePreview: userFirstLine.slice(0, 100),
    assistantExcerptLen: a.length,
    titleModelFromEnv: !!process.env.TITLE_MODEL?.trim(),
  });

  const prompt = `Name this chat for the sidebar. Read ONLY the user's first message below.

Rules:
- Reply with ONE short topic label: 3 to 7 words.
- Summarize what they want or the subject — do NOT copy their message or repeat their wording.
- Like a folder name: "Climate essay help", "React hook bug", "Meal plan ideas".
- No quotes. No period at the end. No explanation. Just the label.

Examples (user message → your reply):
"write me an essay of your choice" → Creative writing request
"why does my useEffect run twice" → React useEffect behavior
"plan a 3 day trip to Kyoto" → Kyoto trip planning

User's first message:
---
${u || "(empty)"}
---

Optional context (assistant reply beginning, for disambiguation only):
---
${a ? a.slice(0, 240) : "(none yet)"}
---

Your label:`;

  const genBody = {
    model: m,
    prompt,
    stream: false,
    keep_alive: keepAlive,
    options: {
      num_predict: 64,
      temperature: 0.25,
      stop: ["\n\n", "\nUser", "\n---"],
      ...(titleNumCtx ? { num_ctx: titleNumCtx } : {}),
    },
  };

  async function tryChatStructured(): Promise<string | null> {
    const system = `You name chat folders. Reply with ONLY 2-7 words — nothing else.
No reasoning, numbered steps, or quotes. No period at the end.
If the user only greets (hi, hello, hey, good morning, etc.), reply exactly: Friendly greeting
If the message is empty or has no topic, reply: New conversation`;

    const userBlock = `First user message:
"""
${u || "(empty)"}
"""

Assistant reply beginning (context only):
"""
${a ? a.slice(0, 320) : "(none)"}
"""

Folder name only:`;

    async function postChat(think: "low" | undefined) {
      const body: Record<string, unknown> = {
        model: m,
        stream: false,
        messages: [
          { role: "system", content: system },
          { role: "user", content: userBlock },
        ],
        options: {
          num_predict: 48,
          temperature: 0.12,
          stop: ["\n", "\n\n"],
          ...(titleNumCtx ? { num_ctx: titleNumCtx } : {}),
        },
      };
      if (think) body.think = think;
      body.keep_alive = keepAlive;
      return fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: titleSignal ?? AbortSignal.timeout(90_000),
      });
    }

    let res = await postChat("low");
    if (res.status === 400 || res.status === 422) {
      logChatTitle("try_chat_structured", { retryWithoutThink: true, firstStatus: res.status });
      res = await postChat(undefined);
    }

    const data = res.ok ? await res.json().catch(() => null) : null;
    const raw = extractTitleCompletionText(data);
    const out = finalizeTitleFromRaw(raw, userFirstLine);
    logChatTitle("try_chat_structured", {
      httpOk: res.ok,
      httpStatus: res.status,
      rawLen: raw.length,
      rawPreview: raw.slice(0, 160),
      accepted: out,
    });
    return out;
  }

  async function tryChatUserOnly(): Promise<string | null> {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: m,
        stream: false,
        messages: [
          {
            role: "user",
            content: `${prompt}\n\nRemember: a short topic label only, not their words.`,
          },
        ],
        options: {
          num_predict: 56,
          temperature: 0.2,
          ...(titleNumCtx ? { num_ctx: titleNumCtx } : {}),
        },
        keep_alive: keepAlive,
      }),
      signal: titleSignal ?? AbortSignal.timeout(90_000),
    });
    const data = res.ok ? await res.json().catch(() => null) : null;
    const raw = extractTitleCompletionText(data);
    const out = finalizeTitleFromRaw(raw, userFirstLine);
    logChatTitle("try_chat", {
      httpOk: res.ok,
      httpStatus: res.status,
      rawLen: raw.length,
      rawPreview: raw.slice(0, 160),
      accepted: out,
    });
    return out;
  }

  async function tryGenerate(): Promise<string | null> {
    const res = await fetch(`${baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(genBody),
      signal: titleSignal ?? AbortSignal.timeout(90_000),
    });
    const data = res.ok ? await res.json().catch(() => null) : null;
    const raw = extractTitleCompletionText(data);
    const out = finalizeTitleFromRaw(raw, userFirstLine);
    logChatTitle("try_generate", {
      httpOk: res.ok,
      httpStatus: res.status,
      rawLen: raw.length,
      rawPreview: raw.slice(0, 160),
      accepted: out,
    });
    return out;
  }

  async function tryMinimalGenerate(): Promise<string | null> {
    const mini = `In 4-6 words, what is the user trying to do or discuss? User wrote:\n"${u.slice(0, 600)}"\n\nAnswer (label only):`;
    const res = await fetch(`${baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: m,
        prompt: mini,
        stream: false,
        keep_alive: keepAlive,
        options: {
          num_predict: 40,
          temperature: 0.2,
          stop: ["\n"],
          ...(titleNumCtx ? { num_ctx: titleNumCtx } : {}),
        },
      }),
      signal: titleSignal ?? AbortSignal.timeout(90_000),
    });
    const data = res.ok ? await res.json().catch(() => null) : null;
    const raw = extractTitleCompletionText(data);
    const out = finalizeTitleFromRaw(raw, userFirstLine);
    logChatTitle("try_minimal_generate", {
      httpOk: res.ok,
      httpStatus: res.status,
      rawLen: raw.length,
      rawPreview: raw.slice(0, 160),
      accepted: out,
    });
    return out;
  }

  async function tryJsonTitle(): Promise<string | null> {
    const jsonPrompt = `Return ONLY one JSON object. No markdown, no prose before or after.
Required format: a single key "title" whose value is a short string you write yourself summarizing the user's goal (a few words, no quotes inside the value, no angle brackets).

Do not output schema hints, placeholders, or instructions inside the title value. Do not copy the user message verbatim.

User message:
${u.slice(0, 900)}`;
    const res = await fetch(`${baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: m,
        prompt: jsonPrompt,
        stream: false,
        keep_alive: keepAlive,
        options: {
          num_predict: 96,
          temperature: 0.15,
          stop: ["\n\n"],
          ...(titleNumCtx ? { num_ctx: titleNumCtx } : {}),
        },
      }),
      signal: titleSignal ?? AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      logChatTitle("try_json", {
        httpOk: false,
        httpStatus: res.status,
        step: "request",
        accepted: null,
      });
      return null;
    }
    const data: unknown = await res.json().catch(() => null);
    const raw = extractTitleCompletionText(data);
    const block = raw.match(/\{[\s\S]*\}/);
    if (!block) {
      logChatTitle("try_json", {
        httpOk: true,
        httpStatus: res.status,
        step: "no_json_block",
        rawPreview: raw.slice(0, 200),
        accepted: null,
      });
      return null;
    }
    try {
      const parsed = JSON.parse(block[0]) as { title?: unknown };
      if (typeof parsed.title !== "string") {
        logChatTitle("try_json", {
          step: "title_not_string",
          parsedKeys: parsed && typeof parsed === "object" ? Object.keys(parsed) : [],
          accepted: null,
        });
        return null;
      }
      const out = finalizeTitleFromRaw(String(parsed.title), userFirstLine);
      logChatTitle("try_json", {
        step: "parsed",
        rawTitlePreview: String(parsed.title).slice(0, 120),
        accepted: out,
      });
      return out;
    } catch (e) {
      logChatTitle("try_json", {
        step: "json_parse_error",
        message: e instanceof Error ? e.message : String(e),
        blockPreview: block[0].slice(0, 200),
        accepted: null,
      });
      return null;
    }
  }

  try {
    const winner =
      (await tryChatStructured()) ??
      (await tryChatUserOnly()) ??
      (await tryGenerate()) ??
      (await tryMinimalGenerate()) ??
      (await tryJsonTitle());
    logChatTitle("done", { accepted: winner ?? null, usedFallback: winner == null });
    return winner;
  } catch (e) {
    console.error("[chat-title]", "ollamaSuggestChatTitle_error", {
      message: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}
