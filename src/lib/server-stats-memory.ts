/**
 * Linux `mem.used` from /proc is (total − MemFree) and counts page cache as "used", which reads ~99% on healthy systems.
 * Prefer MemAvailable via systeminformation's `available`: "in use" ≈ total − available.
 */
export function memoryUsedDisplayBytes(mem: { total: number; used: number; available: number }): number {
  if (mem.total <= 0) return 0;
  if (
    typeof mem.available === "number" &&
    mem.available > 0 &&
    mem.available <= mem.total
  ) {
    return Math.min(mem.total, Math.max(0, mem.total - mem.available));
  }
  return Math.min(mem.used, mem.total);
}

export function memoryUsagePercent(mem: Parameters<typeof memoryUsedDisplayBytes>[0]): number {
  if (mem.total <= 0) return 0;
  return (memoryUsedDisplayBytes(mem) / mem.total) * 100;
}
