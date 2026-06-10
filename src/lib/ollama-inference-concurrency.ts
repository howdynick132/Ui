import { getOrCreateAppConfig } from "@/lib/app-config";
import {
  clampConcurrentStreamsSetting,
  createConcurrencySemaphore,
} from "@/lib/concurrent-stream-limit";

const slots = createConcurrencySemaphore();

let cachedLimit = 4;
let cachedLimitAt = 0;
const LIMIT_CACHE_MS = 5_000;

export function invalidateOllamaInferenceLimitCache(): void {
  cachedLimitAt = 0;
}

export async function getOllamaInferenceLimit(): Promise<number> {
  const now = Date.now();
  if (now - cachedLimitAt < LIMIT_CACHE_MS) return cachedLimit;
  const cfg = await getOrCreateAppConfig();
  cachedLimit = clampConcurrentStreamsSetting(cfg.maxConcurrentChatStreams);
  cachedLimitAt = now;
  return cachedLimit;
}

export async function acquireOllamaInferenceSlot(): Promise<void> {
  const limit = await getOllamaInferenceLimit();
  await slots.acquire(limit);
}

export function releaseOllamaInferenceSlot(): void {
  slots.release(cachedLimit);
}

/** Wrap a streaming Ollama body so the inference slot is released when the stream ends. */
export function wrapOllamaInferenceBody(
  body: ReadableStream<Uint8Array> | null
): ReadableStream<Uint8Array> | null {
  if (!body) return null;
  let released = false;
  const releaseOnce = () => {
    if (released) return;
    released = true;
    releaseOllamaInferenceSlot();
  };
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) controller.enqueue(value);
        }
      } finally {
        releaseOnce();
        try {
          controller.close();
        } catch {
          /* ignore */
        }
      }
    },
    cancel() {
      releaseOnce();
    },
  });
}

/**
 * Fetch Ollama inference endpoints (`/api/chat`, `/api/generate`) with a process-wide slot
 * limit matching admin **Concurrency** (`maxConcurrentChatStreams`).
 */
export async function ollamaInferenceFetch(
  url: string,
  init?: RequestInit
): Promise<Response> {
  await acquireOllamaInferenceSlot();
  try {
    const res = await fetch(url, init);
    if (!res.ok || !res.body) {
      releaseOllamaInferenceSlot();
      return res;
    }
    const wrapped = wrapOllamaInferenceBody(res.body);
    return new Response(wrapped, { status: res.status, headers: res.headers });
  } catch (e) {
    releaseOllamaInferenceSlot();
    throw e;
  }
}

export async function withOllamaInferenceSlot<T>(fn: () => Promise<T>): Promise<T> {
  await acquireOllamaInferenceSlot();
  try {
    return await fn();
  } finally {
    releaseOllamaInferenceSlot();
  }
}
