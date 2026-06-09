import { loadavg } from "node:os";
import { NextResponse } from "next/server";
import si from "systeminformation";
import { requireAdmin } from "@/lib/admin-auth";
import { memoryUsagePercent, memoryUsedDisplayBytes } from "@/lib/server-stats-memory";
import {
  gpuDisplayModel,
  looksLikeNvidia,
  pickPrimaryGpu,
  tryNvidiaClocksMhz,
  type GpuController,
} from "@/lib/server-stats-gpu";
import { computeStorageBreakdown } from "@/lib/server-storage-breakdown";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const [load1, load5, load15] = loadavg();

    const [
      cpu,
      mem,
      currentLoad,
      fsSize,
      osInfo,
      timeInfo,
      networkStats,
      graphics,
      cpuTemp,
      cpuSpeed,
    ] = await Promise.all([
      si.cpu(),
      si.mem(),
      si.currentLoad(),
      si.fsSize(),
      si.osInfo(),
      si.time(),
      si.networkStats(),
      si.graphics().catch(() => ({ controllers: [] as unknown[] })),
      si.cpuTemperature().catch(() => ({ main: null, max: null, chipset: null })),
      si.cpuCurrentSpeed().catch(() => null),
    ]);

    const rootFs = fsSize.find((f) => f.mount === "/") ?? fsSize[0];
    const storageBreakdown =
      rootFs && typeof rootFs.used === "number"
        ? await computeStorageBreakdown(rootFs.used)
        : null;
    const totalNet = networkStats.reduce(
      (acc, n) => ({
        rx: acc.rx + (n.rx_bytes ?? 0),
        tx: acc.tx + (n.tx_bytes ?? 0),
      }),
      { rx: 0, tx: 0 }
    );

    const gpus = (graphics as { controllers?: GpuController[] }).controllers ?? [];
    const gpu = pickPrimaryGpu(gpus);

    const ghzToMhz = (g: number) => Math.round(g * 1000);
    const cpuMhzCurrent = cpuSpeed?.avg != null ? ghzToMhz(cpuSpeed.avg) : Math.round(cpu.speed * 1000);
    const cpuMhzMax =
      cpuSpeed?.max != null ? ghzToMhz(cpuSpeed.max) : Math.round((cpu.speedMax || cpu.speed) * 1000);

    const tempFull = cpuTemp as {
      main?: number | null;
      max?: number | null;
      chipset?: number | null;
    };

    const nvidiaClocks = gpu && looksLikeNvidia(gpu) ? tryNvidiaClocksMhz(gpu) : null;

    return NextResponse.json({
      cpu: {
        manufacturer: cpu.manufacturer,
        brand: cpu.brand,
        cores: cpu.cores,
        physicalCores: cpu.physicalCores,
        speed: cpu.speed,
        speedMax: cpu.speedMax,
        loadCurrent: currentLoad.currentLoad,
        loadAvg: [load1, load5, load15],
        mhzCurrent: cpuMhzCurrent,
        mhzMax: Math.max(cpuMhzMax, cpuMhzCurrent),
      },
      memory: {
        total: mem.total,
        /** Raw SI value (includes cache on Linux); prefer `usedDisplay` + `usagePercent` in UI. */
        used: mem.used,
        usedDisplay: memoryUsedDisplayBytes(mem),
        usagePercent: memoryUsagePercent(mem),
        active: mem.active,
        available: mem.available,
      },
      gpu: gpu
        ? {
            model: gpuDisplayModel(gpu),
            vram: gpu.vram,
            utilizationGpu: gpu.utilizationGpu ?? null,
            temperatureGpu: gpu.temperatureGpu ?? null,
            memoryTotal: gpu.memoryTotal ?? null,
            memoryUsed: gpu.memoryUsed ?? null,
            clocksGraphicsMHz: nvidiaClocks?.graphicsCurrent ?? null,
            clocksGraphicsMaxMHz: nvidiaClocks?.graphicsMax ?? null,
            clocksMemoryMHz: nvidiaClocks?.memoryCurrent ?? null,
            clocksMemoryMaxMHz: nvidiaClocks?.memoryMax ?? null,
          }
        : null,
      storage: rootFs
        ? {
            size: rootFs.size,
            used: rootFs.used,
            use: rootFs.use,
            mount: rootFs.mount,
            breakdown: storageBreakdown,
          }
        : null,
      network: {
        rxBytes: totalNet.rx,
        txBytes: totalNet.tx,
      },
      os: {
        platform: osInfo.platform,
        distro: osInfo.distro,
        release: osInfo.release,
        uptime: timeInfo.uptime,
      },
      temperatures: {
        cpu: tempFull.main ?? null,
        cpuMax: tempFull.max ?? null,
        chipset: tempFull.chipset ?? null,
      },
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ error: "Stats unavailable", detail: message }, { status: 500 });
  }
}
