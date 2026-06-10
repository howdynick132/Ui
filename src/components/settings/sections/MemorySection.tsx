"use client";

import { useState } from "react";
import { ConfirmModal } from "@/components/UiModal";
import {
  SettingsDangerButton,
  SettingsRow,
  SettingsSectionBody,
  SettingsSectionHeader,
  SettingsSwitch,
} from "@/components/settings/SettingsPrimitives";
import type { useUserSettings } from "@/components/settings/useUserSettings";
import type { UserSettingsData } from "@/lib/user-settings-types";

export function MemorySection({
  data,
  patchOptimistic,
  onOpenManage,
}: {
  data: UserSettingsData;
  patchOptimistic: ReturnType<typeof useUserSettings>["patchOptimistic"];
  onOpenManage: () => void;
}) {
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  return (
    <div className="settings-section motion-list">
      <SettingsSectionHeader title="Memory" />
      <SettingsSectionBody>
        <SettingsRow
          label="Memory"
          description="Let the assistant use saved notes about you in conversations."
        >
          <SettingsSwitch
            checked={data.memoryEnabled}
            onClick={() => {
              const v = !data.memoryEnabled;
              void patchOptimistic("memoryEnabled", v, { memoryEnabled: v });
            }}
          />
        </SettingsRow>
        <SettingsRow
          label="Automatic save to memories"
          description="Save meaningful long-term facts like projects, names, trips, and important preferences — not random small facts."
        >
          <SettingsSwitch
            checked={data.memoryAutoSave}
            onClick={() => {
              const v = !data.memoryAutoSave;
              void patchOptimistic("memoryAutoSave", v, { memoryAutoSave: v });
            }}
          />
        </SettingsRow>
        <SettingsRow
          label="Ask before remembering something new"
          description="Show a prompt to approve or deny before adding a new memory."
        >
          <SettingsSwitch
            checked={data.memoryAskBeforeSave}
            onClick={() => {
              const v = !data.memoryAskBeforeSave;
              void patchOptimistic("memoryAskBeforeSave", v, { memoryAskBeforeSave: v });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Show when memory was used">
          <SettingsSwitch
            checked={data.memoryShowWhenUsed}
            onClick={() => {
              const v = !data.memoryShowWhenUsed;
              void patchOptimistic("memoryShowWhenUsed", v, { memoryShowWhenUsed: v });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Review saved memories">
          <button type="button" onClick={onOpenManage} className="settings-button settings-button-secondary">
            Review
          </button>
        </SettingsRow>
        <SettingsRow label="Clear all memories" align="start">
          <SettingsDangerButton onClick={() => setClearOpen(true)}>Clear all memories</SettingsDangerButton>
        </SettingsRow>
      </SettingsSectionBody>
      <ConfirmModal
        open={clearOpen}
        title="Clear all memories"
        message="Delete every saved memory? This cannot be undone."
        confirmLabel="Clear all"
        danger
        onCancel={() => setClearOpen(false)}
        onConfirm={async () => {
          setClearing(true);
          try {
            await fetch("/api/memories", { method: "DELETE" });
            setClearOpen(false);
          } finally {
            setClearing(false);
          }
        }}
      />
      {clearing ? null : null}
    </div>
  );
}
