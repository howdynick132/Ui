/** Clamp admin "max concurrent chat streams" (1–8). */
export function clampConcurrentStreamsSetting(n: number): number {
  const x = Math.floor(Number(n));
  if (!Number.isFinite(x)) return 4;
  return Math.max(1, Math.min(8, x));
}

/**
 * Counting semaphore with correct waiter handoff (release transfers the slot to a waiter
 * instead of decrement-then-wake, which can let a new caller steal the slot).
 */
export function createConcurrencySemaphore() {
  let active = 0;
  const waiters: Array<() => void> = [];

  async function acquire(max: number | null | undefined): Promise<void> {
    if (max == null || max <= 0) return;
    if (active < max) {
      active++;
      return;
    }
    await new Promise<void>((resolve) => waiters.push(resolve));
  }

  function release(max: number | null | undefined): void {
    if (max == null || max <= 0) return;
    const next = waiters.shift();
    if (next) {
      next();
      return;
    }
    active--;
  }

  function activeCount(): number {
    return active;
  }

  return { acquire, release, activeCount };
}
