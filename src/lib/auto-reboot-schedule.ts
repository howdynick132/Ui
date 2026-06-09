/**
 * `autoRebootHours` stores the clock hour (0–23) for a once-per-day reboot.
 * Legacy installs used 1–168 as an interval in hours; map those to a safe default.
 */
export function normalizeAutoRebootClockHour(stored: number): number {
  if (Number.isInteger(stored) && stored >= 0 && stored <= 23) return stored;
  return 3;
}

export function localCalendarDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
