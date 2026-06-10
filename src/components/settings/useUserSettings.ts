"use client";

import { useCallback, useRef, useState } from "react";
import { readResponseJson } from "@/lib/read-response-json";
import type { ThemeName } from "@/lib/theme";
import type { UserSettingsData } from "@/lib/user-settings-types";

export type SettingsPatch = Partial<
  Omit<UserSettingsData, "email" | "isAdmin" | "resolvedTheme" | "webSearchEnabled" | "appVersion" | "profilePictureUrl">
> & {
  currentPassword?: string;
  newPassword?: string;
};

type UseUserSettingsOptions = {
  onResolvedThemeChange?: (t: ThemeName) => void;
  /** Called after a successful load or patch with the latest server snapshot. */
  onSaved?: (data: UserSettingsData) => void;
};

export function useUserSettings(options?: UseUserSettingsOptions) {
  const [data, setData] = useState<UserSettingsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const dataRef = useRef<UserSettingsData | null>(null);
  dataRef.current = data;

  const onThemeRef = useRef(options?.onResolvedThemeChange);
  const onSavedRef = useRef(options?.onSaved);
  onThemeRef.current = options?.onResolvedThemeChange;
  onSavedRef.current = options?.onSaved;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/settings");
      const j = await readResponseJson(r, {} as UserSettingsData & { error?: string });
      if (!r.ok) {
        setError(j.error ?? "Could not load settings");
        return;
      }
      setData(j);
      onThemeRef.current?.(j.resolvedTheme);
    } catch {
      setError("Could not load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  const patch = useCallback(async (body: SettingsPatch, key = "field") => {
    setSavingKey(key);
    setError(null);
    const prev = dataRef.current;
    try {
      const r = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await readResponseJson(r, {} as UserSettingsData & { error?: string; ok?: boolean });
      if (!r.ok) {
        setError(j.error ?? "Save failed");
        return null;
      }
      setData(j);
      onThemeRef.current?.(j.resolvedTheme);
      onSavedRef.current?.(j);
      return j;
    } catch {
      setError("Network error");
      if (prev) setData(prev);
      return null;
    } finally {
      setSavingKey(null);
    }
  }, []);

  const patchOptimistic = useCallback(
    async <K extends keyof UserSettingsData>(key: K, value: UserSettingsData[K], patchBody: SettingsPatch) => {
      const prev = dataRef.current;
      if (prev) setData({ ...prev, [key]: value });
      const result = await patch(patchBody, String(key));
      if (!result && prev) setData(prev);
      return result !== null;
    },
    [patch]
  );

  /** Apply a server snapshot (e.g. avatar upload) without another network round-trip. */
  const applySnapshot = useCallback((next: UserSettingsData) => {
    setData(next);
    onThemeRef.current?.(next.resolvedTheme);
    onSavedRef.current?.(next);
  }, []);

  return { data, loading, error, savingKey, load, patch, patchOptimistic, applySnapshot, setError };
}
