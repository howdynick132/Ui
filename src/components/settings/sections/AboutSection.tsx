"use client";

import { useEffect, useState } from "react";
import { StorageBar } from "@/components/settings/StorageBar";
import {
  SettingsRow,
  SettingsSectionBody,
  SettingsSectionHeader,
} from "@/components/settings/SettingsPrimitives";
import { readResponseJson } from "@/lib/read-response-json";
import type { UserSettingsData } from "@/lib/user-settings-types";

type StoragePayload = {
  storage: {
    size: number;
    used: number;
    use: number;
    breakdown: {
      systemBytes: number;
      modelsBytes: number;
      userDataBytes: number;
    } | null;
  } | null;
};

export function AboutSection({ data }: { data: UserSettingsData }) {
  const [storage, setStorage] = useState<StoragePayload["storage"]>(null);
  const [storageLoading, setStorageLoading] = useState(true);
  const [supportOpen, setSupportOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      setStorageLoading(true);
      try {
        const r = await fetch("/api/system/storage-summary");
        const j = await readResponseJson(r, {} as StoragePayload);
        if (r.ok) setStorage(j.storage ?? null);
      } catch {
        setStorage(null);
      } finally {
        setStorageLoading(false);
      }
    })();
  }, []);

  return (
    <div className="settings-section motion-list">
      <SettingsSectionHeader title="About" />
      <SettingsSectionBody>
        <div className="settings-storage-block">
          <div className="settings-label">Storage</div>
          {storageLoading ? (
            <p className="mt-2 text-sm text-[var(--muted)]">Loading storage…</p>
          ) : (
            <StorageBar storage={storage} />
          )}
        </div>
        <SettingsRow label="App version">
          <span className="text-sm text-[var(--foreground)]">
            {data.appVersion} <span className="text-[var(--muted)]">(Beta)</span>
          </span>
        </SettingsRow>
        <SettingsRow label="Help / contact support">
          <button type="button" className="settings-button settings-button-secondary" onClick={() => undefined}>
            Contact support
          </button>
        </SettingsRow>
        <SettingsRow label="Support" align="start">
          <div className="flex w-full flex-col items-end gap-2">
            <button
              type="button"
              className="settings-button settings-button-secondary"
              onClick={() => setSupportOpen((o) => !o)}
            >
              {supportOpen ? "Hide" : "Show"} support tools
            </button>
            {supportOpen ? (
              <button type="button" className="settings-button settings-button-secondary" onClick={() => undefined}>
                Diagnostics export
              </button>
            ) : null}
          </div>
        </SettingsRow>
      </SettingsSectionBody>
    </div>
  );
}
