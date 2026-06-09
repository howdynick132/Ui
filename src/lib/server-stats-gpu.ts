import { execFileSync } from "node:child_process";

/** Controller entry from systeminformation `graphics().controllers` (Linux + nvidia-smi merge). */
export type GpuController = {
  vendor?: string;
  model?: string;
  name?: string;
  vram?: number | null;
  memoryTotal?: number | null;
  memoryUsed?: number | null;
  utilizationGpu?: number | null;
  temperatureGpu?: number | null;
  clockCore?: number | null;
  clockMemory?: number | null;
  pciBus?: string;
  busAddress?: string;
};

export function looksLikeNvidia(c: GpuController): boolean {
  const blob = `${c.vendor ?? ""} ${c.model ?? ""} ${c.name ?? ""}`.toLowerCase();
  return blob.includes("nvidia");
}

/**
 * Prefer a discrete NVIDIA GPU with nvidia-smi VRAM stats over an Intel iGPU listed first in lspci order.
 */
export function pickPrimaryGpu(controllers: GpuController[]): GpuController | undefined {
  if (!controllers.length) return undefined;
  const nvidia = controllers.filter(looksLikeNvidia);
  if (nvidia.length === 0) return controllers[0];
  const withVram = nvidia.find((c) => c.memoryTotal != null && c.memoryTotal > 0);
  return withVram ?? nvidia[nvidia.length - 1];
}

export type NvidiaClockRow = {
  graphicsCurrent: number;
  graphicsMax: number;
  memoryCurrent: number;
  memoryMax: number;
};

function normalizePciSegment(s: string): string {
  return s
    .toLowerCase()
    .replace(/^00000000:/, "")
    .replace(/^[0-9a-f]{4}:/, "")
    .trim();
}

function parseNvidiaClockCsv(stdout: string): Array<{ busId: string } & NvidiaClockRow> {
  const rows: Array<{ busId: string } & NvidiaClockRow> = [];
  for (const line of stdout.trim().split("\n")) {
    if (!line.trim()) continue;
    const parts = line.split(", ").map((s) => s.trim());
    if (parts.length < 5) continue;
    const [busId, gCur, mCur, gMax, mMax] = parts;
    const graphicsCurrent = Math.round(parseFloat(gCur));
    const memoryCurrent = Math.round(parseFloat(mCur));
    const graphicsMax = Math.round(parseFloat(gMax));
    const memoryMax = Math.round(parseFloat(mMax));
    if ([graphicsCurrent, memoryCurrent, graphicsMax, memoryMax].some((n) => Number.isNaN(n))) continue;
    rows.push({ busId, graphicsCurrent, graphicsMax, memoryCurrent, memoryMax });
  }
  return rows;
}

/**
 * Reads current vs max graphics/memory clocks from nvidia-smi (not systeminformation's two "current" fields).
 * Matches PCI bus to the chosen controller when possible; otherwise uses the first GPU line.
 */
export function tryNvidiaClocksMhz(gpu: GpuController): NvidiaClockRow | null {
  try {
    const out = execFileSync(
      "nvidia-smi",
      [
        "--query-gpu=pci.bus_id,clocks.current.graphics,clocks.current.memory,clocks.max.graphics,clocks.max.memory",
        "--format=csv,noheader,nounits",
      ],
      { encoding: "utf-8", timeout: 8000, maxBuffer: 256 * 1024 }
    );
    const parsed = parseNvidiaClockCsv(out);
    if (parsed.length === 0) return null;

    const keys = [gpu.pciBus, gpu.busAddress].filter(Boolean).map((s) => normalizePciSegment(String(s)));
    for (const row of parsed) {
      const rb = normalizePciSegment(row.busId);
      if (keys.some((k) => k && (rb.endsWith(k) || k.endsWith(rb) || rb.includes(k)))) {
        return row;
      }
    }
    return parsed[0];
  } catch {
    return null;
  }
}

/** Display name: nvidia-smi product name beats lspci "Device xxxx". */
export function gpuDisplayModel(gpu: GpuController): string {
  const n = gpu.name?.trim();
  const m = gpu.model?.trim();
  if (n) return n;
  if (m) return m;
  return "GPU";
}
