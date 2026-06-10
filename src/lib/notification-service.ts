"use client";

import type { UserSettingsData } from "@/lib/user-settings-types";

let chimeAudio: HTMLAudioElement | null = null;

function getChime(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!chimeAudio) {
    chimeAudio = new Audio(
      "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA="
    );
    chimeAudio.volume = 0.25;
  }
  return chimeAudio;
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (typeof Notification === "undefined") return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  const result = await Notification.requestPermission();
  return result === "granted";
}

export function playReplyChime(settings: UserSettingsData | null | undefined) {
  if (!settings?.soundEffects) return;
  const audio = getChime();
  if (!audio) return;
  void audio.play().catch(() => undefined);
}

export function notifyReplyFinished(settings: UserSettingsData | null | undefined, title?: string) {
  if (!settings?.notifyReplyFinished) return;
  playReplyChime(settings);
  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    new Notification(title ?? "Reply finished", { body: "Your assistant has finished responding." });
  }
}

export function notifyDownloadReady(settings: UserSettingsData | null | undefined, modelName: string) {
  if (!settings?.notifyDownloadReady) return;
  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    new Notification("Model ready", { body: `${modelName} is ready to use.` });
  }
}

export type ServerAlert = {
  id: string;
  severity: "warning" | "error";
  message: string;
  href: string;
};

export async function pollServerAlerts(): Promise<ServerAlert[]> {
  try {
    const r = await fetch("/api/admin/system/alerts");
    if (!r.ok) return [];
    const d = (await r.json()) as { alerts?: ServerAlert[] };
    return d.alerts ?? [];
  } catch {
    return [];
  }
}

export function notifyServerAlert(alert: ServerAlert) {
  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    const n = new Notification("Server needs attention", { body: alert.message });
    n.onclick = () => {
      window.location.href = alert.href;
    };
  }
}
