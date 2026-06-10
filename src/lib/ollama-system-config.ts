import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import { clampConcurrentStreamsSetting } from "@/lib/concurrent-stream-limit";
import { envOllamaBase } from "@/lib/ollama";
import { ollamaBaseIsLocalService, waitForOllamaHttp } from "@/lib/ollama-gpu-recovery";

const execFileAsync = promisify(execFile);

const OVERRIDE_DIR = "/etc/systemd/system/ollama.service.d";
const OVERRIDE_FILE = path.join(OVERRIDE_DIR, "localchat-concurrency.conf");

async function runSystemctl(args: string[]): Promise<void> {
  try {
    await execFileAsync("systemctl", args, { timeout: 120_000, windowsHide: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("ENOENT") || msg.includes("not found")) {
      throw new Error("systemctl is not available on this host");
    }
    try {
      await execFileAsync("sudo", ["systemctl", ...args], { timeout: 120_000, windowsHide: true });
    } catch (sudoErr) {
      const sudoMsg = sudoErr instanceof Error ? sudoErr.message : String(sudoErr);
      throw new Error(`${msg}; sudo retry failed: ${sudoMsg}`);
    }
  }
}

async function writeOverrideFile(parallel: number): Promise<void> {
  const content = `[Service]\nEnvironment="OLLAMA_NUM_PARALLEL=${parallel}"\n`;
  try {
    await fs.mkdir(OVERRIDE_DIR, { recursive: true });
    await fs.writeFile(OVERRIDE_FILE, content, "utf8");
    return;
  } catch {
    await execFileAsync(
      "sudo",
      ["bash", "-c", `mkdir -p '${OVERRIDE_DIR}' && cat > '${OVERRIDE_FILE}' <<'EOF'\n${content}EOF`],
      { timeout: 30_000, windowsHide: true }
    );
  }
}

export type OllamaParallelApplyResult = {
  applied: boolean;
  parallel: number;
  local: boolean;
  error?: string;
};

async function readOverrideParallel(): Promise<number | null> {
  try {
    const raw = await fs.readFile(OVERRIDE_FILE, "utf8");
    const m = raw.match(/OLLAMA_NUM_PARALLEL=(\d+)/);
    return m ? parseInt(m[1]!, 10) : null;
  } catch {
    return null;
  }
}

/**
 * Sync Ollama's `OLLAMA_NUM_PARALLEL` to the admin concurrency slider (local Ollama only).
 * Writes a systemd drop-in and restarts the service so parallel slots match the UI setting.
 */
export async function applyOllamaNumParallelFromAdmin(
  parallel: number,
  options?: { restartIfUnchanged?: boolean }
): Promise<OllamaParallelApplyResult> {
  const n = clampConcurrentStreamsSetting(parallel);
  const base = envOllamaBase();
  if (!ollamaBaseIsLocalService(base)) {
    return {
      applied: false,
      parallel: n,
      local: false,
      error: "OLLAMA_BASE_URL points at a remote host — set OLLAMA_NUM_PARALLEL there manually.",
    };
  }

  try {
    const current = await readOverrideParallel();
    const needsRestart = options?.restartIfUnchanged === true || current !== n;
    await writeOverrideFile(n);
    if (!needsRestart) {
      return { applied: true, parallel: n, local: true };
    }
    await runSystemctl(["daemon-reload"]);
    await runSystemctl(["restart", "ollama"]);
    const up = await waitForOllamaHttp(base, { maxWaitMs: 60_000 });
    if (!up) {
      return {
        applied: false,
        parallel: n,
        local: true,
        error: "Ollama did not become reachable after restart.",
      };
    }
    return { applied: true, parallel: n, local: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { applied: false, parallel: n, local: true, error: msg };
  }
}

/** Best-effort apply on process boot (does not fail startup). */
export async function ensureOllamaNumParallelOnBoot(parallel: number): Promise<void> {
  const r = await applyOllamaNumParallelFromAdmin(parallel, { restartIfUnchanged: false });
  if (!r.applied && r.local && r.error) {
    console.warn("[ollama-system-config] could not sync OLLAMA_NUM_PARALLEL on boot:", r.error);
  }
}
