export function bytesToGb(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

export function storageBarPercentsOfTotal(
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

export const STORAGE_SEGMENTS = {
  system: "bg-[var(--chart-system)]",
  models: "bg-[var(--chart-models)]",
  userData: "bg-[var(--chart-user)]",
  usedSimple: "bg-[var(--chart-models)]",
  free: "bg-[var(--foreground)]/[0.12]",
} as const;
