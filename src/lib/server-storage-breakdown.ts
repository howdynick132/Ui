import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { envOllamaBase } from "@/lib/ollama";

const execFileAsync = promisify(execFile);

async function directorySizeBytesWalk(dir: string): Promise<number> {
  let total = 0;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        total += await directorySizeBytesWalk(p);
      } else if (e.isFile()) {
        const s = await stat(p);
        total += s.size;
      }
    } catch {
      /* unreadable entries */
    }
  }
  return total;
}

/**
 * Disk usage: try `du` (several binary paths), then recursive walk (accurate when `du` is missing from PATH).
 */
export async function pathDiskUsageBytesReliable(target: string): Promise<number | null> {
  if (!target || !existsSync(target)) return null;
  const bins = ["/usr/bin/du", "/bin/du", "du"];
  for (const bin of bins) {
    try {
      const { stdout } = await execFileAsync(bin, ["-sk", target], {
        timeout: 180_000,
        maxBuffer: 1024 * 1024,
      });
      const first = stdout.toString().trim().split(/\s+/)[0];
      const kb = parseInt(first, 10);
      if (Number.isFinite(kb) && kb >= 0) return kb * 1024;
    } catch {
      /* next */
    }
  }
  try {
    const st = await stat(target);
    if (st.isFile()) return st.size;
    if (st.isDirectory()) return await directorySizeBytesWalk(target);
  } catch {
    return null;
  }
  return null;
}

/** Directory containing the SQLite file (chats, memories, prefs, sessions, etc.). */
export function resolveSqliteDataDir(): string | null {
  const url = process.env.DATABASE_URL?.trim() ?? "";
  if (!url.startsWith("file:")) return null;
  let rest = url.slice("file:".length);
  if (rest.startsWith("//")) rest = rest.slice(2);
  try {
    rest = decodeURIComponent(rest);
  } catch {
    return null;
  }
  const abs = path.isAbsolute(rest) ? rest : path.resolve(/* turbopackIgnore: true */ process.cwd(), rest);
  return path.dirname(abs);
}

function uniqueExistingDirs(paths: (string | undefined)[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of paths) {
    const t = p?.trim();
    if (!t || seen.has(t) || !existsSync(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

/** Prefer the first existing Ollama blobs directory (common install layouts). */
export function resolveOllamaModelsDir(): string | null {
  const candidates = uniqueExistingDirs([
    process.env.OLLAMA_MODELS,
    path.join(/* turbopackIgnore: true */ homedir(), ".ollama", "models"),
    "/root/.ollama/models",
    "/var/lib/ollama/models",
    "/usr/share/ollama/.ollama/models",
    "/usr/local/share/ollama/.ollama/models",
  ]);
  return candidates[0] ?? null;
}

/** Sum of `size` from Ollama /api/tags when the models directory is missing or `du` is wrong. */
export async function ollamaTagsTotalSizeBytes(): Promise<number> {
  const base = envOllamaBase().replace(/\/$/, "");
  try {
    const res = await fetch(`${base}/api/tags`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return 0;
    const data = (await res.json()) as { models?: { size?: number }[] };
    return (data.models ?? []).reduce(
      (acc, m) => acc + (typeof m.size === "number" && m.size > 0 ? m.size : 0),
      0
    );
  } catch {
    return 0;
  }
}

export type StorageBreakdown = {
  systemBytes: number;
  modelsBytes: number;
  userDataBytes: number;
  modelsPath: string | null;
  userDataPath: string | null;
  /** When blobs dir was not measured but /api/tags reported sizes. */
  modelsSource: "disk" | "api";
};

/**
 * Split root `used` into system (remainder), models, and app data when we can measure paths or Ollama API.
 */
export async function computeStorageBreakdown(totalUsedBytes: number): Promise<StorageBreakdown | null> {
  const userDataPath = resolveSqliteDataDir();
  const modelsPath = resolveOllamaModelsDir();

  let userDataBytes = 0;
  if (userDataPath) {
    userDataBytes = (await pathDiskUsageBytesReliable(userDataPath)) ?? 0;
  }

  let modelsBytes = 0;
  let modelsSource: "disk" | "api" = "disk";
  if (modelsPath) {
    modelsBytes = (await pathDiskUsageBytesReliable(modelsPath)) ?? 0;
  }
  if (modelsBytes === 0) {
    const api = await ollamaTagsTotalSizeBytes();
    if (api > 0) {
      modelsBytes = api;
      modelsSource = "api";
    }
  } else {
    modelsSource = "disk";
  }

  const hasSignal =
    userDataPath != null || modelsPath != null || userDataBytes > 0 || modelsBytes > 0;
  if (!hasSignal) return null;

  let accounted = userDataBytes + modelsBytes;
  if (accounted > totalUsedBytes && totalUsedBytes > 0) {
    const f = totalUsedBytes / accounted;
    userDataBytes = Math.floor(userDataBytes * f);
    modelsBytes = Math.floor(modelsBytes * f);
    accounted = userDataBytes + modelsBytes;
  }

  const systemBytes = Math.max(0, totalUsedBytes - accounted);

  return {
    systemBytes,
    modelsBytes,
    userDataBytes,
    modelsPath,
    userDataPath,
    modelsSource,
  };
}
