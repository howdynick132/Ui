import {
  localCalendarDayKey,
  normalizeAutoRebootClockHour,
} from "@/lib/auto-reboot-schedule";
import { getOrCreateAppConfig, invalidateAppConfigCache } from "@/lib/app-config";
import prisma from "@/lib/prisma";
import { hostPowerControlsEnabled, triggerHostReboot } from "@/lib/host-power";

let started = false;

/**
 * Periodic check: when auto-reboot is enabled, reboot once per calendar day (server local time)
 * at autoRebootHours:autoRebootMinute (clock hour 0–23 and minute 0–59).
 */
export function startAutoRebootWorker(): void {
  if (started) return;
  if (process.env.NEXT_RUNTIME === "edge") return;
  started = true;

  const intervalMs = 60_000;
  setInterval(() => {
    void tick();
  }, intervalMs);
}

async function tick(): Promise<void> {
  if (!hostPowerControlsEnabled()) return;

  try {
    const cfg = await getOrCreateAppConfig();
    if (!cfg.autoRebootEnabled) return;

    const now = new Date();
    const clockHour = normalizeAutoRebootClockHour(cfg.autoRebootHours);
    const clockMinute = cfg.autoRebootMinute;
    if (now.getHours() !== clockHour || now.getMinutes() !== clockMinute) return;

    const today = localCalendarDayKey(now);

    if (!cfg.lastAutoRebootAt) {
      await prisma.appConfig.update({
        where: { id: "default" },
        data: { lastAutoRebootAt: now },
      });
      invalidateAppConfigCache();
      return;
    }

    const lastDay = localCalendarDayKey(cfg.lastAutoRebootAt);
    if (lastDay === today) return;

    await prisma.appConfig.update({
      where: { id: "default" },
      data: { lastAutoRebootAt: now },
    });
    invalidateAppConfigCache();
    triggerHostReboot();
  } catch {
    /* ignore */
  }
}
