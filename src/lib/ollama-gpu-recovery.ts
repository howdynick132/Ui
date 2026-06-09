import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  ensureOllamaModelReady,
  fetchOllamaPsModelMemory,
  type OllamaPsModelMemory,
} from "@/lib/ollama";

const execFileAsync = promisify(execFile);

const MIN_MODEL_BYTES = 500 * 1024 * 1024; // 500 MB — only treat as offload issue for "large" loads
const MAX_VRAM_WHEN_SUSPECT_CPU = 100 * 1024 * 1024; // < 100 MB on VRAM while model is "large" → CPU

/** True when the base URL is this machine (GPU recovery only makes sense for local Ollama). */
export function ollamaBaseIsLocalService(base: string): boolean {
  const u = base.replace(/\/$/, "").trim();
  if (!u) return true;
  try {
    const parsed = new URL(u.startsWith("http") ? u : `http://${u}`);
    const h = (parsed.hostname || "").toLowerCase();
    return h === "127.0.0.1" || h === "localhost" || h === "::1";
  } catch {
    return true;
  }
}

/** Ollama loaded the model with almost all weights in RAM, not GPU VRAM. */
export function modelLoadLooksCpuOnlyVram(mem: OllamaPsModelMemory | null): boolean {
  if (!mem || mem.total <= 0) return false;
  if (mem.total < MIN_MODEL_BYTES) return false;
  if (mem.vram >= mem.total * 0.15) return false; // at least 15% on GPU → OK
  return mem.vram < MAX_VRAM_WHEN_SUSPECT_CPU;
}

async function httpPingOllama(base: string, signal?: AbortSignal): Promise<boolean> {
  const root = base.replace(/\/$/, "");
  try {
    const r = await fetch(`${root}/api/tags`, {
      cache: "no-store",
      signal: signal ?? AbortSignal.timeout(3000),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * Best-effort restart of the local `ollama` systemd unit. Requires the Next.js
 * process to be allowed to run `systemctl restart ollama` (often the same as launch.py / root).
 */
export async function restartOllamaSystemdService(): Promise<{ ok: boolean; error?: string }> {
  try {
    await execFileAsync("systemctl", ["restart", "ollama"], { timeout: 120_000, windowsHide: true });
    return { ok: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, error: message };
  }
}

export async function waitForOllamaHttp(
  baseUrl: string,
  init?: { maxWaitMs?: number; signal?: AbortSignal }
): Promise<boolean> {
  const max = init?.maxWaitMs ?? 45_000;
  const signal = init?.signal;
  const t0 = Date.now();
  while (Date.now() - t0 < max) {
    if (signal?.aborted) return false;
    if (await httpPingOllama(baseUrl, signal)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

export const OLLAMA_GPU_RESTART_USER_MESSAGE = "Ollama error, restarting...";

type SendFn = (o: Record<string, unknown>) => void;

/**
 * If the model is loaded but on CPU, restart local Ollama, warm the model again, and emit
 * `ollama_restarting` events for the UI. No-op for remote Ollama or when disabled.
 */
export async function ensureOllamaGpuOrRecoverWithEvents(init: {
  baseUrl: string;
  model: string;
  numCtx: number;
  keepAlive: string | number;
  send: SendFn;
  signal: AbortSignal;
}): Promise<void> {
  if (process.env.OLLAMA_DISABLE_GPU_RECOVERY === "1") return;
  const { baseUrl, model, numCtx, keepAlive, send, signal } = init;
  if (!ollamaBaseIsLocalService(baseUrl)) return;

  const m = model.trim();
  if (!m) return;

  await ensureOllamaModelReady(baseUrl, m, { numCtx, signal, keepAlive });
  if (signal.aborted) return;
  const mem0 = await fetchOllamaPsModelMemory(baseUrl, m, { signal });
  if (!modelLoadLooksCpuOnlyVram(mem0)) return;

  send({ type: "ollama_restarting", message: OLLAMA_GPU_RESTART_USER_MESSAGE, phase: "running" });
  if (signal.aborted) {
    send({ type: "ollama_restarting", phase: "complete" });
    return;
  }

  const restarted = await restartOllamaSystemdService();
  if (!restarted.ok) {
    send({ type: "ollama_restarting", phase: "complete" });
    throw new Error(
      `Could not restart Ollama: ${restarted.error ?? "systemctl failed"}. Fix GPU/permissions or set OLLAMA_DISABLE_GPU_RECOVERY=1.`
    );
  }

  const up = await waitForOllamaHttp(baseUrl, { maxWaitMs: 60_000, signal });
  send({ type: "ollama_restarting", phase: "complete" });
  if (!up) {
    throw new Error("Ollama did not become reachable after restart. Check systemctl status ollama.");
  }
  if (signal.aborted) return;

  await ensureOllamaModelReady(baseUrl, m, { numCtx, signal, keepAlive });
  const mem1 = await fetchOllamaPsModelMemory(baseUrl, m, { signal });
  if (modelLoadLooksCpuOnlyVram(mem1)) {
    throw new Error(
      "Ollama restarted, but the model is still not using GPU memory. Check NVIDIA driver and ollama logs (journalctl -u ollama -e)."
    );
  }
}
