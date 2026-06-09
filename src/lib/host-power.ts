import { spawn } from "node:child_process";

/**
 * Host reboot/shutdown from admin API and auto-reboot worker are enabled by default.
 * Set ENABLE_HOST_POWER_CONTROLS=0 to disable (e.g. shared hosting or containers without privileges).
 */
export function hostPowerControlsEnabled(): boolean {
  return process.env.ENABLE_HOST_POWER_CONTROLS !== "0";
}

function runDetached(cmd: string, args: string[]): void {
  const child = spawn(cmd, args, {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}

/** Best-effort immediate reboot (Linux and typical POSIX). */
export function triggerHostReboot(): void {
  if (!hostPowerControlsEnabled()) return;
  runDetached("shutdown", ["-r", "now"]);
}

/** Best-effort power off (Linux and typical POSIX). */
export function triggerHostShutdown(): void {
  if (!hostPowerControlsEnabled()) return;
  runDetached("shutdown", ["-h", "now"]);
}
