"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmModalPill } from "@/components/UiModal";

type Stats = {
  cpu: {
    brand: string;
    cores: number;
    physicalCores: number;
    loadCurrent: number;
    loadAvg: [number, number, number];
    mhzCurrent: number;
    mhzMax: number;
  };
  memory: {
    total: number;
    used: number;
    usedDisplay: number;
    usagePercent: number;
    available: number;
  };
  gpu: {
    model: string;
    utilizationGpu: number | null;
    temperatureGpu: number | null;
    memoryTotal: number | null;
    memoryUsed: number | null;
    clocksGraphicsMHz: number | null;
    clocksGraphicsMaxMHz: number | null;
    clocksMemoryMHz: number | null;
    clocksMemoryMaxMHz: number | null;
  } | null;
  storage: {
    size: number;
    used: number;
    use: number;
    mount?: string;
    breakdown: {
      systemBytes: number;
      modelsBytes: number;
      userDataBytes: number;
      modelsPath: string | null;
      userDataPath: string | null;
      modelsSource: "disk" | "api";
    } | null;
  } | null;
  network: { rxBytes: number; txBytes: number };
  os: { uptime: number };
  temperatures: {
    cpu: number | null;
    cpuMax: number | null;
    chipset: number | null;
  };
};

/** Always show bytes as GB (e.g. 231.5 GB), never TB. */
function bytesToGb(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/** Apple-style bar: shares of total disk; tiny non-zero categories get a minimum visible width then renormalized. */
function storageBarPercentsOfTotal(
  size: number,
  used: number,
  breakdown: { systemBytes: number; modelsBytes: number; userDataBytes: number } | null | undefined
): { sys: number; mod: number; usr: number; free: number; mode: "empty" | "simple" | "full" } {
  if (size <= 0) return { sys: 0, mod: 0, usr: 0, free: 0, mode: "empty" };
  const freeBytes = Math.max(0, size - used);
  let freePct = (freeBytes / size) * 100;
  if (!breakdown) {
    const usedPct = (used / size) * 100;
    return { sys: usedPct, mod: 0, usr: 0, free: freePct, mode: "simple" };
  }
  let sys = (breakdown.systemBytes / size) * 100;
  let mod = (breakdown.modelsBytes / size) * 100;
  let usr = (breakdown.userDataBytes / size) * 100;
  const usedPct = (used / size) * 100;
  let cat = sys + mod + usr;
  if (cat > 0 && Math.abs(cat - usedPct) > 0.15) {
    const f = usedPct / cat;
    sys *= f;
    mod *= f;
    usr *= f;
    cat = sys + mod + usr;
  }
  const MIN = 0.14;
  if (breakdown.modelsBytes > 0) mod = Math.max(mod, MIN);
  if (breakdown.userDataBytes > 0) usr = Math.max(usr, MIN);
  const sum = sys + mod + usr + freePct;
  if (sum > 100) {
    const f = 100 / sum;
    sys *= f;
    mod *= f;
    usr *= f;
    freePct *= f;
  }
  return { sys, mod, usr, free: freePct, mode: "full" };
}

/** Warm storage palette (iOS-style): red → orange → yellow; free stays neutral. */
const STORAGE_SEGMENTS = {
  system: "bg-[var(--chart-system)]",
  models: "bg-[var(--chart-models)]",
  userData: "bg-[var(--chart-user)]",
  /** Simple mode (no breakdown): orange = “all used” */
  usedSimple: "bg-[var(--chart-models)]",
  free: "bg-[var(--foreground)]/[0.12]",
} as const;

/** Network totals: prefer MB like the reference. */
function formatNetMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.round(bytes / 1024)} KB`;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/** Interpret GPU memory fields: large values = bytes, else MiB. */
function gpuMemGbPair(used: number | null, total: number | null): { used: number; total: number; pct: number } | null {
  if (total == null || total <= 0) return null;
  const toBytes = (n: number) => (n > 100_000_000 ? n : n * 1024 * 1024);
  const uB = used != null && used >= 0 ? toBytes(used) : 0;
  const tB = toBytes(total);
  const pct = tB > 0 ? Math.min(100, Math.round((uB / tB) * 100)) : 0;
  return { used: uB / 1024 ** 3, total: tB / 1024 ** 3, pct };
}

function clampPct(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function useAnimatedScalar(target: number, durationMs = 750): number {
  const [display, setDisplay] = useState(target);
  const displayRef = useRef(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    displayRef.current = display;
  }, [display]);

  useEffect(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    const from = displayRef.current;
    if (Math.abs(from - target) < 0.01) {
      queueMicrotask(() => {
        displayRef.current = target;
        setDisplay(target);
      });
      return;
    }
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const ease = 1 - (1 - p) ** 3;
      const next = from + (target - from) * ease;
      displayRef.current = next;
      setDisplay(next);
      if (p < 1) rafRef.current = requestAnimationFrame(tick);
      else {
        rafRef.current = null;
        displayRef.current = target;
        setDisplay(target);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, [target, durationMs]);

  return display;
}

function DonutGauge({
  pct,
  size = 112,
  stroke = 7,
  centerLabel,
  sublabel,
}: {
  pct: number;
  size?: number;
  stroke?: number;
  /** When set, shown in center instead of animated % */
  centerLabel?: React.ReactNode;
  sublabel?: React.ReactNode;
}) {
  const animPct = useAnimatedScalar(pct);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clampPct(animPct) / 100);

  return (
    <div className="flex flex-col items-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="block -rotate-90" aria-hidden>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            className="stroke-[var(--background)]"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            className="stroke-[var(--foreground)] transition-[stroke-dashoffset] duration-700 ease-out"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center leading-tight">
          <div className="text-2xl font-semibold tabular-nums text-[var(--foreground)]">
            {centerLabel ?? <>{Math.round(animPct)}%</>}
          </div>
          {sublabel ? <div className="mt-0.5 text-xs text-[var(--muted)]">{sublabel}</div> : null}
        </div>
      </div>
    </div>
  );
}

function HBar({
  pct,
  labelLeft,
  labelRight,
}: {
  pct: number;
  labelLeft?: string;
  labelRight?: string;
}) {
  const w = useAnimatedScalar(clampPct(pct));
  return (
    <div>
      {(labelLeft || labelRight) && (
        <div className="mb-1 flex justify-between text-[11px] text-[var(--muted)]">
          <span>{labelLeft}</span>
          <span>{labelRight}</span>
        </div>
      )}
      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--background)]">
        <div
          className="h-full rounded-full bg-[var(--foreground)] transition-all duration-700 ease-out"
          style={{ width: `${clampPct(w)}%` }}
        />
      </div>
    </div>
  );
}

function HardwareCard({
  title,
  meta,
  children,
  className = "",
}: {
  title: string;
  meta?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={"hardware-card motion-fade-up p-4 sm:p-5 " + className}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-sm font-semibold text-[var(--foreground)]">{title}</h2>
        {meta ? <div className="text-right text-xs text-[var(--muted)]">{meta}</div> : null}
      </div>
      {children}
    </section>
  );
}

function HardwareStat({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="hardware-kpi">
      <div className="text-[11px] font-medium uppercase text-[var(--muted)]">{label}</div>
      <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--foreground)]">{value}</div>
    </div>
  );
}

export function AdminServerDashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shutdownOpen, setShutdownOpen] = useState(false);
  const [powerMsg, setPowerMsg] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/system/stats");
      const d = (await r.json()) as Stats & { error?: string };
      if (!r.ok) {
        setError(d.error ?? "Stats failed");
        return;
      }
      setStats(d);
      setError(null);
    } catch {
      setError("Network error");
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void loadStats();
    });
    const t = window.setInterval(() => void loadStats(), 10_000);
    return () => clearInterval(t);
  }, [loadStats]);

  async function reboot() {
    setPowerMsg(null);
    const r = await fetch("/api/admin/system/reboot", { method: "POST" });
    const d = (await r.json()) as { error?: string; message?: string };
    if (!r.ok) setPowerMsg(d.error ?? "Reboot not available");
    else setPowerMsg(d.message ?? "Reboot scheduled");
  }

  async function shutdown() {
    setPowerMsg(null);
    const r = await fetch("/api/admin/system/shutdown", { method: "POST" });
    const d = (await r.json()) as { error?: string; message?: string };
    if (!r.ok) setPowerMsg(d.error ?? "Shutdown not available");
    else setPowerMsg(d.message ?? "Shutdown scheduled");
    setShutdownOpen(false);
  }

  const cpuPct = stats ? clampPct(stats.cpu.loadCurrent) : 0;
  const memPct =
    stats && stats.memory.total > 0
      ? clampPct(
          typeof stats.memory.usagePercent === "number"
            ? stats.memory.usagePercent
            : ((stats.memory.total - stats.memory.available) / stats.memory.total) * 100
        )
      : 0;
  const diskPct = stats?.storage ? clampPct(stats.storage.use) : 0;
  const gpuUtilPct = stats?.gpu?.utilizationGpu != null ? clampPct(stats.gpu.utilizationGpu) : 0;
  const gpuMem = stats?.gpu ? gpuMemGbPair(stats.gpu.memoryUsed, stats.gpu.memoryTotal) : null;
  const gpuMemPct = gpuMem ? gpuMem.pct : 0;

  const cpuTemp = stats?.temperatures.cpu ?? stats?.temperatures.cpuMax;
  const gpuTemp = stats?.gpu?.temperatureGpu ?? null;
  const storageTempLabel = stats?.temperatures.chipset ?? stats?.temperatures.cpuMax;

  const [l1, l5, l15] = stats?.cpu.loadAvg ?? [0, 0, 0];
  const loadStr = `${l1.toFixed(2)} / ${l5.toFixed(2)} / ${l15.toFixed(2)}`;

  const cpuMhzPct =
    stats && stats.cpu.mhzMax > 0
      ? clampPct((stats.cpu.mhzCurrent / stats.cpu.mhzMax) * 100)
      : 0;

  const br = stats?.storage?.breakdown;
  const barPercents = stats?.storage
    ? storageBarPercentsOfTotal(stats.storage.size, stats.storage.used, br)
    : { sys: 0, mod: 0, usr: 0, free: 0, mode: "empty" as const };
  const segSysAnim = useAnimatedScalar(barPercents.sys);
  const segModAnim = useAnimatedScalar(barPercents.mod);
  const segUsrAnim = useAnimatedScalar(barPercents.usr);
  const segFreeAnim = useAnimatedScalar(barPercents.free);
  const memoryUsedBytes = stats ? stats.memory.usedDisplay ?? stats.memory.used : 0;
  const storageFreeBytes = stats?.storage ? Math.max(0, stats.storage.size - stats.storage.used) : 0;

  return (
    <div className="admin-page-shell">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-4">
        <header className="hardware-hero motion-fade-up p-4 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase text-[var(--muted)]">Admin</p>
              <h1 className="mt-1 text-2xl font-semibold text-[var(--foreground)]">Hardware</h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--muted)]">
                Live server health, resource usage, and power controls.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs text-[var(--muted)]">
                {error ? "Stats unavailable" : stats ? "Live stats" : "Waiting for stats"}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void reboot()} className="settings-button settings-button-secondary">
                  Reboot
                </button>
                <button type="button" onClick={() => setShutdownOpen(true)} className="settings-button bg-[var(--danger)] text-white hover:brightness-95">
                  Shutdown
                </button>
              </div>
            </div>
          </div>
          {powerMsg ? <p className="mt-4 text-sm text-[var(--muted)]">{powerMsg}</p> : null}
          {error ? <p className="mt-4 text-sm text-[var(--error-fg)]">{error}</p> : null}
        </header>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-4">
          <HardwareCard title="CPU" meta={stats ? String(stats.cpu.physicalCores ?? stats.cpu.cores) + " cores" : "—"}>
            <p className="mt-1 line-clamp-2 text-xs text-[var(--muted)]">{stats?.cpu.brand ?? "—"}</p>
            <div className="mt-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-3xl font-semibold tabular-nums text-[var(--foreground)]">{Math.round(cpuPct)}%</div>
                <div className="mt-1 text-xs text-[var(--muted)]">Current load</div>
              </div>
              <DonutGauge pct={cpuPct} size={92} stroke={6} sublabel={cpuTemp != null ? cpuTemp.toFixed(1) + "°C" : undefined} />
            </div>
            <div className="mt-4">
              <HBar pct={cpuMhzPct} labelLeft={String(stats?.cpu.mhzCurrent ?? "—") + " MHz"} labelRight={String(stats?.cpu.mhzMax ?? "—") + " MHz"} />
            </div>
          </HardwareCard>

          <HardwareCard title="Memory" meta={stats ? Math.round(memPct) + "% used" : "—"}>
            <div className="mt-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-3xl font-semibold tabular-nums text-[var(--foreground)]">{Math.round(memPct)}%</div>
                <div className="mt-1 text-xs text-[var(--muted)]">{stats ? bytesToGb(memoryUsedBytes) + " of " + bytesToGb(stats.memory.total) : "—"}</div>
              </div>
              <DonutGauge pct={memPct} size={92} stroke={6} />
            </div>
            <div className="mt-4">
              <HBar pct={memPct} labelLeft="Used" labelRight={stats ? bytesToGb(stats.memory.total) : "—"} />
            </div>
          </HardwareCard>

          <HardwareCard title="GPU" meta={stats?.gpu ? "1 device" : "Not detected"}>
            <p className="mt-1 line-clamp-2 text-xs text-[var(--muted)]">{stats?.gpu?.model ?? "No GPU detected"}</p>
            <div className="mt-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-3xl font-semibold tabular-nums text-[var(--foreground)]">{Math.round(gpuUtilPct)}%</div>
                <div className="mt-1 text-xs text-[var(--muted)]">{gpuTemp != null ? gpuTemp.toFixed(1) + "°C" : "Utilization"}</div>
              </div>
              <DonutGauge pct={gpuUtilPct} size={92} stroke={6} />
            </div>
            <div className="mt-4 space-y-3">
              {gpuMem ? (
                <HBar pct={gpuMemPct} labelLeft={gpuMem.used.toFixed(1) + " / " + gpuMem.total.toFixed(1) + " GB"} labelRight={gpuMemPct + "% VRAM"} />
              ) : (
                <p className="text-xs text-[var(--muted)]">VRAM data unavailable</p>
              )}
            </div>
          </HardwareCard>

          <HardwareCard title="Storage" meta={stats?.storage ? diskPct.toFixed(1) + "% full" : "—"}>
            <div className="mt-4">
              <div className="text-3xl font-semibold tabular-nums text-[var(--foreground)]">{stats?.storage ? diskPct.toFixed(1) + "%" : "—"}</div>
              <div className="mt-1 text-xs text-[var(--muted)]">
                {stats?.storage ? bytesToGb(stats.storage.used) + " of " + bytesToGb(stats.storage.size) + " used" : "No storage data"}
              </div>
            </div>
            {stats?.storage && barPercents.mode !== "empty" ? (
              <div className="mt-5">
                <div className="flex h-3 w-full overflow-hidden rounded-full ring-1 ring-[var(--foreground)]/10" role="img" aria-label="Disk usage by category and free space">
                  {barPercents.mode === "simple" && segSysAnim > 0 ? (
                    <div className={"h-full shrink-0 transition-[width] duration-700 ease-out " + STORAGE_SEGMENTS.usedSimple} style={{ width: clampPct(segSysAnim) + "%" }} title="Used" />
                  ) : null}
                  {barPercents.mode === "full" ? (
                    <>
                      <div className={"h-full shrink-0 transition-[width] duration-700 ease-out " + STORAGE_SEGMENTS.system} style={{ width: clampPct(segSysAnim) + "%" }} title="System" />
                      <div className={"h-full shrink-0 transition-[width] duration-700 ease-out " + STORAGE_SEGMENTS.models} style={{ width: clampPct(segModAnim) + "%" }} title="Models" />
                      <div className={"h-full shrink-0 transition-[width] duration-700 ease-out " + STORAGE_SEGMENTS.userData} style={{ width: clampPct(segUsrAnim) + "%" }} title="Chats & user data" />
                    </>
                  ) : null}
                  {segFreeAnim > 0 ? <div className={"h-full shrink-0 transition-[width] duration-700 ease-out " + STORAGE_SEGMENTS.free} style={{ width: clampPct(segFreeAnim) + "%" }} title="Free" /> : null}
                </div>
              </div>
            ) : null}
          </HardwareCard>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.35fr_1fr]">
          <HardwareCard title="Storage Breakdown" className="min-h-[14rem]">
            {stats?.storage && barPercents.mode !== "empty" ? (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(barPercents.mode === "full" && br
                  ? [
                      { key: "sys", label: "System", bytes: br.systemBytes, swatch: STORAGE_SEGMENTS.system },
                      { key: "mod", label: "Models", bytes: br.modelsBytes, swatch: STORAGE_SEGMENTS.models },
                      { key: "usr", label: "Chats & user data", bytes: br.userDataBytes, swatch: STORAGE_SEGMENTS.userData },
                      { key: "free", label: "Free", bytes: storageFreeBytes, swatch: STORAGE_SEGMENTS.free },
                    ]
                  : [
                      { key: "used", label: "Used", bytes: stats.storage.used, swatch: STORAGE_SEGMENTS.usedSimple },
                      { key: "free", label: "Free", bytes: storageFreeBytes, swatch: STORAGE_SEGMENTS.free },
                    ]
                ).map((row) => (
                  <div key={row.key} className="hardware-kpi flex items-center gap-3">
                    <span className={"h-3 w-3 shrink-0 rounded-full ring-1 ring-[var(--sidebar-border)] " + row.swatch} aria-hidden />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--foreground)]">{row.label}</div>
                      <div className="mt-0.5 text-xs tabular-nums text-[var(--muted)]">{bytesToGb(row.bytes)}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-4 text-sm text-[var(--muted)]">No storage data.</p>
            )}
          </HardwareCard>

          <HardwareCard title="System">
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">
              <HardwareStat label="Uptime" value={stats ? formatUptime(stats.os.uptime) : "—"} />
              <HardwareStat label="Load 1m / 5m / 15m" value={<span className="font-mono text-xs">{stats ? loadStr : "—"}</span>} />
              <HardwareStat label="Network sent" value={stats ? formatNetMb(stats.network.txBytes) : "—"} />
              <HardwareStat label="Network received" value={stats ? formatNetMb(stats.network.rxBytes) : "—"} />
            </div>
          </HardwareCard>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <HardwareCard title="Temperatures">
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              {[
                { label: "CPU", value: cpuTemp },
                { label: "GPU", value: gpuTemp },
                { label: "Storage", value: storageTempLabel },
              ].map(({ label, value }) => (
                <HardwareStat key={label} label={label} value={value != null ? value.toFixed(1) + "°C" : "—"} />
              ))}
            </div>
          </HardwareCard>

          <HardwareCard title="GPU Details" meta={stats?.gpu?.model ?? "—"}>
            <div className="mt-4 space-y-4">
              {gpuMem ? <HBar pct={gpuMemPct} labelLeft="VRAM" labelRight={gpuMem.used.toFixed(1) + " / " + gpuMem.total.toFixed(1) + " GB"} /> : null}
              {stats?.gpu?.clocksGraphicsMHz != null && stats.gpu.clocksGraphicsMaxMHz != null && stats.gpu.clocksGraphicsMaxMHz > 0 ? (
                <HBar
                  pct={clampPct((stats.gpu.clocksGraphicsMHz / stats.gpu.clocksGraphicsMaxMHz) * 100)}
                  labelLeft="Graphics clock"
                  labelRight={stats.gpu.clocksGraphicsMHz + " / " + stats.gpu.clocksGraphicsMaxMHz + " MHz"}
                />
              ) : null}
              {stats?.gpu?.clocksMemoryMHz != null && stats.gpu.clocksMemoryMaxMHz != null ? (
                <p className="text-xs text-[var(--muted)]">VRAM clock: {stats.gpu.clocksMemoryMHz} / {stats.gpu.clocksMemoryMaxMHz} MHz</p>
              ) : null}
              {!stats?.gpu ? <p className="text-sm text-[var(--muted)]">GPU details unavailable.</p> : null}
            </div>
          </HardwareCard>
        </div>
      </div>

      <ConfirmModalPill
        open={shutdownOpen}
        title="Shutdown Server"
        message="Warning: After shutdown, you cannot restart the server remotely."
        confirmLabel="Confirm Shutdown"
        cancelLabel="Cancel"
        extraActions={[
          {
            label: "Reboot",
            onClick: () => void reboot(),
          },
        ]}
        danger
        onCancel={() => setShutdownOpen(false)}
        onConfirm={() => shutdown()}
      />
    </div>
  );
}
