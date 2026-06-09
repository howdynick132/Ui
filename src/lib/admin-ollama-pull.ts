import type { OllamaPullJob, User } from "@prisma/client";
import prisma from "@/lib/prisma";
import { ollamaPullStream } from "@/lib/ollama";

const TERMINAL = new Set(["completed", "failed", "cancelled"]);

type JobWithStarter = OllamaPullJob & {
  startedBy: Pick<User, "email" | "displayName">;
};

let reconciledThisProcess = false;

const STALE_PULL_MS = 3 * 60 * 1000;

/**
 * Marks `pulling` jobs as failed if they have not been updated for several minutes
 * (e.g. server restart with no active worker). Active pulls touch the row regularly.
 */
export async function reconcileStalePullJobs(): Promise<void> {
  if (reconciledThisProcess) return;
  reconciledThisProcess = true;
  try {
    const cutoff = new Date(Date.now() - STALE_PULL_MS);
    await prisma.ollamaPullJob.updateMany({
      where: { status: "pulling", updatedAt: { lt: cutoff } },
      data: {
        status: "failed",
        error: "Pull stalled or server restarted — no progress updates.",
        completedAt: new Date(),
        lastLine: null,
      },
    });
  } catch {
    /* ignore */
  }
}

const pullAbortControllers = new Map<string, AbortController>();

export function serializePullJob(job: JobWithStarter) {
  return {
    id: job.id,
    modelName: job.modelName,
    status: job.status,
    progress: job.progress,
    completedBytes: job.completedBytes != null ? job.completedBytes.toString() : null,
    totalBytes: job.totalBytes != null ? job.totalBytes.toString() : null,
    error: job.error,
    lastLine: job.lastLine,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    completedAt: job.completedAt?.toISOString() ?? null,
    startedBy: {
      email: job.startedBy.email,
      displayName: job.startedBy.displayName,
    },
  };
}

function parseNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return null;
}

/** Ollama may send byte counts as JSON numbers or strings (large blobs need string). */
function parseSizeField(v: unknown): bigint | null {
  if (typeof v === "string" && /^\d+$/.test(v.trim())) {
    try {
      return BigInt(v.trim());
    } catch {
      return null;
    }
  }
  const n = parseNum(v);
  if (n === null || n < 0 || !Number.isFinite(n)) return null;
  try {
    return BigInt(Math.floor(n));
  } catch {
    return null;
  }
}

const lastProgressWrite = new Map<string, number>();
const pendingProgress = new Map<
  string,
  { progress: number; completedBytes: bigint | null; totalBytes: bigint | null; lastLine: string | null }
>();

async function writeProgressThrottled(jobId: string, force: boolean): Promise<void> {
  const pending = pendingProgress.get(jobId);
  if (!pending) return;
  const now = Date.now();
  const prev = lastProgressWrite.get(jobId) ?? 0;
  if (!force && now - prev < 400) return;
  lastProgressWrite.set(jobId, now);
  await prisma.ollamaPullJob.update({
    where: { id: jobId },
    data: {
      progress: pending.progress,
      completedBytes: pending.completedBytes,
      totalBytes: pending.totalBytes,
      lastLine: pending.lastLine,
    },
  });
}

async function handlePullChunk(jobId: string, j: Record<string, unknown>): Promise<void> {
  const statusStr = typeof j.status === "string" ? j.status : null;
  const errMsg =
    typeof j.error === "string"
      ? j.error
      : j.error != null
        ? JSON.stringify(j.error)
        : null;

  if (errMsg) {
    pendingProgress.delete(jobId);
    lastProgressWrite.delete(jobId);
    await prisma.ollamaPullJob.update({
      where: { id: jobId },
      data: {
        status: "failed",
        error: errMsg.slice(0, 800),
        completedAt: new Date(),
        lastLine: statusStr,
      },
    });
    return;
  }

  if (statusStr === "success") {
    pendingProgress.delete(jobId);
    lastProgressWrite.delete(jobId);
    await prisma.ollamaPullJob.update({
      where: { id: jobId },
      data: {
        status: "completed",
        progress: 100,
        completedAt: new Date(),
        lastLine: "Complete",
        error: null,
      },
    });
    return;
  }

  const tBig = parseSizeField(j.total);
  const cBig = parseSizeField(j.completed);
  let progress: number | undefined;

  if (tBig !== null && tBig > BigInt(0) && cBig !== null && cBig >= BigInt(0)) {
    progress = Math.min(100, Math.max(0, Number((cBig * BigInt(100)) / tBig)));
  }

  const lastLine =
    statusStr ??
    (typeof j.digest === "string" ? `Pulling ${j.digest.slice(0, 16)}…` : null);

  const prev = pendingProgress.get(jobId);
  pendingProgress.set(jobId, {
    progress: progress ?? prev?.progress ?? 0,
    completedBytes: cBig ?? prev?.completedBytes ?? null,
    totalBytes: tBig ?? prev?.totalBytes ?? null,
    lastLine: lastLine ?? prev?.lastLine ?? null,
  });
  await writeProgressThrottled(jobId, false);
}

export async function runPullJobWorker(jobId: string, modelName: string, baseUrl: string): Promise<void> {
  const ac = new AbortController();
  pullAbortControllers.set(jobId, ac);
  const signal = ac.signal;

  const finish = () => {
    pullAbortControllers.delete(jobId);
  };

  try {
    const res = await ollamaPullStream(baseUrl, modelName, { signal });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      await prisma.ollamaPullJob.update({
        where: { id: jobId },
        data: {
          status: "failed",
          error: (text || `HTTP ${res.status}`).slice(0, 800),
          completedAt: new Date(),
        },
      });
      return;
    }
    if (!res.body) {
      await prisma.ollamaPullJob.update({
        where: { id: jobId },
        data: {
          status: "failed",
          error: "Empty body from Ollama",
          completedAt: new Date(),
        },
      });
      return;
    }

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";

    while (true) {
      const { done, value } = await reader.read();
      if (signal.aborted) {
        await reader.cancel().catch(() => {});
        await prisma.ollamaPullJob.update({
          where: { id: jobId },
          data: {
            status: "cancelled",
            completedAt: new Date(),
            lastLine: "Cancelled",
          },
        });
        return;
      }
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const t = line.trim();
        if (!t) continue;
        let j: Record<string, unknown>;
        try {
          j = JSON.parse(t) as Record<string, unknown>;
        } catch {
          continue;
        }
        await handlePullChunk(jobId, j);
        const row = await prisma.ollamaPullJob.findUnique({
          where: { id: jobId },
          select: { status: true },
        });
        if (row && TERMINAL.has(row.status)) {
          await reader.cancel().catch(() => {});
          return;
        }
      }
    }

    if (buf.trim()) {
      try {
        await handlePullChunk(jobId, JSON.parse(buf.trim()) as Record<string, unknown>);
      } catch {
        /* ignore */
      }
    }

    await writeProgressThrottled(jobId, true);

    const final = await prisma.ollamaPullJob.findUnique({
      where: { id: jobId },
      select: { status: true },
    });
    if (final && !TERMINAL.has(final.status)) {
      pendingProgress.delete(jobId);
      lastProgressWrite.delete(jobId);
      await prisma.ollamaPullJob.update({
        where: { id: jobId },
        data: {
          status: "completed",
          progress: 100,
          completedAt: new Date(),
          lastLine: "Complete",
        },
      });
    }
  } catch (e) {
    if (signal.aborted) {
      await prisma.ollamaPullJob
        .update({
          where: { id: jobId },
          data: {
            status: "cancelled",
            completedAt: new Date(),
            lastLine: "Cancelled",
          },
        })
        .catch(() => {});
      return;
    }
    const msg = e instanceof Error ? e.message : "Unknown error";
    await prisma.ollamaPullJob
      .update({
        where: { id: jobId },
        data: {
          status: "failed",
          error: msg.slice(0, 800),
          completedAt: new Date(),
        },
      })
      .catch(() => {});
  } finally {
    pendingProgress.delete(jobId);
    lastProgressWrite.delete(jobId);
    finish();
  }
}

export function schedulePullJob(jobId: string, modelName: string, baseUrl: string): void {
  void runPullJobWorker(jobId, modelName, baseUrl);
}

export function abortPullJob(jobId: string): boolean {
  const ac = pullAbortControllers.get(jobId);
  if (ac) {
    ac.abort();
    return true;
  }
  return false;
}
