"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { readResponseJson } from "@/lib/read-response-json";
import type { UserSettingsData } from "@/lib/user-settings-types";
import { applyDisplayPreferences } from "@/lib/apply-display-preferences";

type UserSettingsContextValue = {
  settings: UserSettingsData | null;
  refresh: () => Promise<void>;
  updateLocal: (partial: Partial<UserSettingsData>) => void;
};

const UserSettingsContext = createContext<UserSettingsContextValue | null>(null);

function hasDisplayPreferenceChange(partial: Partial<UserSettingsData>): boolean {
  return (
    partial.resolvedTheme !== undefined ||
    partial.theme !== undefined ||
    partial.textSize !== undefined ||
    partial.chatDensity !== undefined
  );
}

export function UserSettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<UserSettingsData | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/settings");
      if (!r.ok) return;
      const j = (await readResponseJson(r, {})) as UserSettingsData;
      setSettings(j);
      applyDisplayPreferences(j);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const updateLocal = useCallback((partial: Partial<UserSettingsData>) => {
    setSettings((current) => {
      if (!current) return current;
      const next = { ...current, ...partial };
      if (hasDisplayPreferenceChange(partial)) {
        applyDisplayPreferences(next);
      }
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ settings, refresh, updateLocal }),
    [settings, refresh, updateLocal]
  );

  return (
    <UserSettingsContext.Provider value={value}>{children}</UserSettingsContext.Provider>
  );
}

export function useUserSettingsContext() {
  return useContext(UserSettingsContext);
}
