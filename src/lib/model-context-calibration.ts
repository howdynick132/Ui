import type { AppConfig } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  fetchOllamaPsModelMemory,
  ollamaMinimalChatNonStream,
  ollamaUnloadModel,
} from "@/lib/ollama";

/** User-facing copy for SSE + in-chat status (keep in sync everywhere). */
export const CALIBRATION_SSE_MESSAGE = "Calibrating model...";

export const CALIBRATION_SCHEMA_VERSION = 1;
export const VRAM_BUDGET_BYTES = 15.2 * 1024 ** 3;
export const RAM_BUDGET_BYTES = 10 * 1024 ** 3;
export const COMBINED_BUDGET_BYTES = VRAM_BUDGET_BYTES + RAM_BUDGET_BYTES;
const BASELINE_NUM_CTX = 256;
const PROBE_NUM_CTX = 2048;
const FALLBACK_RECOMMENDED = 4096;
const MIN_CTX = 512;
const MAX_CTX = 128_000;
const SLOPE_EPSILON = 4096;

/** Max `num_ctx` returned for auto mode from calibration (not stored; applied only in {@link resolveNumCtxForUi}). */
export const RESOLVED_AUTO_RECOMMENDED_NUM_CTX_MAX = 16384;

function capResolvedAutoRecommendedNumCtx(n: number): number {
  const x = Math.floor(Number(n));
  if (!Number.isFinite(x)) return Math.min(FALLBACK_RECOMMENDED, RESOLVED_AUTO_RECOMMENDED_NUM_CTX_MAX);
  return Math.min(x, RESOLVED_AUTO_RECOMMENDED_NUM_CTX_MAX);
}

export function clampUiNumCtx(n: number): number {
  const x = Math.floor(Number(n));
  if (!Number.isFinite(x)) return 8192;
  return Math.max(MIN_CTX, Math.min(MAX_CTX, x));
}

function combinedUsedCapped(mem: { vram: number; ram: number }): number {
  const v = Math.min(Math.max(0, mem.vram), VRAM_BUDGET_BYTES);
  const r = Math.min(Math.max(0, mem.ram), RAM_BUDGET_BYTES);
  return v + r;
}

function roundCtxDown256(n: number): number {
  const x = Math.floor(n);
  return Math.max(MIN_CTX, Math.min(MAX_CTX, Math.floor(x / 256) * 256));
}

export function computeRecommendedNumCtx(args: {
  used256: number;
  usedProbe: number | null;
  probeNumCtx: number | null;
}): number {
  const { used256, usedProbe, probeNumCtx } = args;
  const remaining = Math.max(0, COMBINED_BUDGET_BYTES - used256);
  if (usedProbe != null && probeNumCtx != null && probeNumCtx > BASELINE_NUM_CTX) {
    const deltaMem = usedProbe - used256;
    const deltaCtx = probeNumCtx - BASELINE_NUM_CTX;
    if (deltaMem > SLOPE_EPSILON && deltaCtx > 0) {
      const slope = deltaMem / deltaCtx;
      const extra = Math.floor(remaining / Math.max(slope, SLOPE_EPSILON));
      return roundCtxDown256(BASELINE_NUM_CTX + extra);
    }
  }
  return FALLBACK_RECOMMENDED;
}

export function calibrationRowIsUsable(
  row: {
    ollamaBaseUrl: string;
    calibrationSchemaVersion: number;
    bytesVram256: bigint;
    bytesRam256: bigint;
    recommendedNumCtx: number;
  },
  baseUrl: string
): boolean {
  const root = baseUrl.replace(/\/$/, "");
  if (row.ollamaBaseUrl !== root) return false;
  if (row.calibrationSchemaVersion < CALIBRATION_SCHEMA_VERSION) return false;
  if (row.recommendedNumCtx < MIN_CTX || row.recommendedNumCtx > MAX_CTX) return false;
  if (row.bytesVram256 < BigInt(0) || row.bytesRam256 < BigInt(0)) return false;
  if (row.bytesVram256 === BigInt(0) && row.bytesRam256 === BigInt(0)) return false;
  return true;
}

export async function findCalibrationRow(modelName: string, baseUrl: string) {
  const root = baseUrl.replace(/\/$/, "");
  const m = modelName.trim();
  if (!m) return null;
  return prisma.modelContextCalibration.findUnique({
    where: { modelName_ollamaBaseUrl: { modelName: m, ollamaBaseUrl: root } },
  });
}

/** Drop persisted calibration when a model is removed from Ollama (same keys as upsert). */
export async function deleteModelContextCalibrationForOllamaModel(args: {
  modelName: string;
  ollamaBaseUrl: string;
}): Promise<void> {
  const root = args.ollamaBaseUrl.replace(/\/$/, "");
  const m = args.modelName.trim();
  if (!m) return;
  await prisma.modelContextCalibration.deleteMany({
    where: { modelName: m, ollamaBaseUrl: root },
  });
}

export async function needsCalibration(modelName: string, baseUrl: string): Promise<boolean> {
  const row = await findCalibrationRow(modelName, baseUrl);
  if (!row) return true;
  return !calibrationRowIsUsable(row, baseUrl);
}

export type CalibrationProgress = { message: string };

/**
 * Resolves `num_ctx` for UI-driven Ollama calls: manual value when auto is off, else stored recommendation.
 * Call {@link ensureUiModelCalibratedIfNeeded} first so a row exists when auto is on.
 */
export async function resolveNumCtxForUi(args: {
  appCfg: AppConfig;
  baseUrl: string;
  modelName: string;
}): Promise<number> {
  const manual = clampUiNumCtx(args.appCfg.manualModelNumCtx);
  if (args.appCfg.autoModelContextEnabled === false) {
    return manual;
  }
  const row = await findCalibrationRow(args.modelName, args.baseUrl);
  if (row && calibrationRowIsUsable(row, args.baseUrl)) {
    return capResolvedAutoRecommendedNumCtx(clampUiNumCtx(row.recommendedNumCtx));
  }
  return capResolvedAutoRecommendedNumCtx(clampUiNumCtx(FALLBACK_RECOMMENDED));
}

async function persistCalibration(args: {
  modelName: string;
  baseUrl: string;
  bytesVram256: bigint;
  bytesRam256: bigint;
  probeNumCtx: number | null;
  bytesVramProbe: bigint | null;
  bytesRamProbe: bigint | null;
  recommendedNumCtx: number;
}) {
  const root = args.baseUrl.replace(/\/$/, "");
  const m = args.modelName.trim();
  await prisma.modelContextCalibration.upsert({
    where: { modelName_ollamaBaseUrl: { modelName: m, ollamaBaseUrl: root } },
    create: {
      modelName: m,
      ollamaBaseUrl: root,
      calibrationSchemaVersion: CALIBRATION_SCHEMA_VERSION,
      baselineNumCtx: BASELINE_NUM_CTX,
      bytesVram256: args.bytesVram256,
      bytesRam256: args.bytesRam256,
      probeNumCtx: args.probeNumCtx,
      bytesVramProbe: args.bytesVramProbe,
      bytesRamProbe: args.bytesRamProbe,
      recommendedNumCtx: clampUiNumCtx(args.recommendedNumCtx),
    },
    update: {
      calibrationSchemaVersion: CALIBRATION_SCHEMA_VERSION,
      baselineNumCtx: BASELINE_NUM_CTX,
      bytesVram256: args.bytesVram256,
      bytesRam256: args.bytesRam256,
      probeNumCtx: args.probeNumCtx,
      bytesVramProbe: args.bytesVramProbe,
      bytesRamProbe: args.bytesRamProbe,
      recommendedNumCtx: clampUiNumCtx(args.recommendedNumCtx),
    },
  });
}

/**
 * Measures memory at 256 (and optionally 2048) ctx, persists profile. Does not unload after finish
 * (caller may warm at final ctx next).
 */
export async function ensureUiModelCalibratedIfNeeded(args: {
  baseUrl: string;
  modelName: string;
  signal?: AbortSignal;
  /** Ollama `keep_alive` for calibration probes (defaults to 5m). */
  keepAlive?: string | number;
  onProgress?: (p: CalibrationProgress) => void;
}): Promise<void> {
  const baseUrl = args.baseUrl.replace(/\/$/, "");
  const modelName = args.modelName.trim();
  if (!modelName) return;

  const existing = await findCalibrationRow(modelName, baseUrl);
  if (existing && calibrationRowIsUsable(existing, baseUrl)) return;

  args.signal?.throwIfAborted();
  args.onProgress?.({ message: CALIBRATION_SSE_MESSAGE });

  await ollamaUnloadModel(baseUrl, modelName).catch(() => null);
  args.signal?.throwIfAborted();

  const res256 = await ollamaMinimalChatNonStream(baseUrl, modelName, {
    numCtx: BASELINE_NUM_CTX,
    signal: args.signal,
    keepAlive: args.keepAlive,
  });
  if (!res256.ok) {
    const t = await res256.text().catch(() => "");
    console.warn("[model-calibration] baseline chat failed", res256.status, t.slice(0, 200));
    await persistCalibration({
      modelName,
      baseUrl,
      bytesVram256: BigInt(0),
      bytesRam256: BigInt(0),
      probeNumCtx: null,
      bytesVramProbe: null,
      bytesRamProbe: null,
      recommendedNumCtx: FALLBACK_RECOMMENDED,
    });
    return;
  }
  await res256.json().catch(() => null);

  args.signal?.throwIfAborted();
  const mem256 = await fetchOllamaPsModelMemory(baseUrl, modelName, { signal: args.signal });
  const used256 = mem256 ? combinedUsedCapped(mem256) : 0;
  const bv256 = mem256 ? BigInt(Math.round(mem256.vram)) : BigInt(0);
  const br256 = mem256 ? BigInt(Math.round(mem256.ram)) : BigInt(0);

  if (!mem256) {
    console.warn("[model-calibration] missing /api/ps after 256 probe; using fallback");
    await persistCalibration({
      modelName,
      baseUrl,
      bytesVram256: BigInt(0),
      bytesRam256: BigInt(0),
      probeNumCtx: null,
      bytesVramProbe: null,
      bytesRamProbe: null,
      recommendedNumCtx: FALLBACK_RECOMMENDED,
    });
    return;
  }

  await ollamaUnloadModel(baseUrl, modelName).catch(() => null);
  args.signal?.throwIfAborted();

  let probeNumCtx: number | null = PROBE_NUM_CTX;
  let bytesVramProbe: bigint | null = null;
  let bytesRamProbe: bigint | null = null;
  let usedProbe: number | null = null;

  const resProbe = await ollamaMinimalChatNonStream(baseUrl, modelName, {
    numCtx: PROBE_NUM_CTX,
    signal: args.signal,
    keepAlive: args.keepAlive,
  });
  if (!resProbe.ok) {
    console.warn("[model-calibration] probe chat failed; using single-point fallback", resProbe.status);
    probeNumCtx = null;
  } else {
    await resProbe.json().catch(() => null);
    args.signal?.throwIfAborted();
    const memP = await fetchOllamaPsModelMemory(baseUrl, modelName, { signal: args.signal });
    if (memP) {
      usedProbe = combinedUsedCapped(memP);
      bytesVramProbe = BigInt(Math.round(memP.vram));
      bytesRamProbe = BigInt(Math.round(memP.ram));
    } else {
      probeNumCtx = null;
    }
  }

  // When /api/ps shows no growth 256→2048, slope is unusable (e.g. gemma4:26b). Try larger ctx so KV shows up.
  if (
    usedProbe != null &&
    probeNumCtx != null &&
    usedProbe - used256 <= SLOPE_EPSILON
  ) {
    const ESCALATED_CTX = [8192, 16_384, 32_768] as const;
    for (const ctx of ESCALATED_CTX) {
      args.signal?.throwIfAborted();
      await ollamaUnloadModel(baseUrl, modelName).catch(() => null);
      args.signal?.throwIfAborted();
      const resE = await ollamaMinimalChatNonStream(baseUrl, modelName, {
        numCtx: ctx,
        signal: args.signal,
        keepAlive: args.keepAlive,
      });
      if (!resE.ok) {
        break;
      }
      await resE.json().catch(() => null);
      args.signal?.throwIfAborted();
      const memE = await fetchOllamaPsModelMemory(baseUrl, modelName, { signal: args.signal });
      if (!memE) {
        break;
      }
      const usedE = combinedUsedCapped(memE);
      const deltaE = usedE - used256;
      if (deltaE > SLOPE_EPSILON) {
        usedProbe = usedE;
        probeNumCtx = ctx;
        bytesVramProbe = BigInt(Math.round(memE.vram));
        bytesRamProbe = BigInt(Math.round(memE.ram));
        break;
      }
    }
  }

  const recommended = computeRecommendedNumCtx({
    used256,
    usedProbe,
    probeNumCtx,
  });

  await persistCalibration({
    modelName,
    baseUrl,
    bytesVram256: bv256,
    bytesRam256: br256,
    probeNumCtx,
    bytesVramProbe,
    bytesRamProbe,
    recommendedNumCtx: recommended,
  });
}
