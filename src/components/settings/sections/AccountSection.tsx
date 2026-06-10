"use client";

import { useEffect, useState } from "react";
import { ProfileAvatarEditor } from "@/components/settings/ProfileAvatarEditor";
import { UpdatePasswordModal } from "@/components/settings/UpdatePasswordModal";
import {
  SettingsDropdown,
  SettingsRow,
  SettingsSectionBody,
  SettingsSectionHeader,
  SettingsSwitch,
} from "@/components/settings/SettingsPrimitives";
import type { useUserSettings } from "@/components/settings/useUserSettings";
import type { UserSettingsData } from "@/lib/user-settings-types";

const COMMON_TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Phoenix",
  "America/Toronto",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Australia/Sydney",
  "UTC",
];

function timezoneOptions(): { value: string; label: string }[] {
  const all =
    typeof Intl !== "undefined" && "supportedValuesOf" in Intl
      ? (Intl as typeof Intl & { supportedValuesOf: (k: string) => string[] }).supportedValuesOf(
          "timeZone"
        )
      : COMMON_TIMEZONES;
  const merged = [...new Set([...COMMON_TIMEZONES, ...all])];
  return merged.map((z) => ({ value: z, label: z.replace(/_/g, " ") }));
}

export function AccountSection({
  data,
  userId,
  patch,
  patchOptimistic,
  onUpdated,
}: {
  data: UserSettingsData;
  userId: string;
  patch: ReturnType<typeof useUserSettings>["patch"];
  patchOptimistic: ReturnType<typeof useUserSettings>["patchOptimistic"];
  onUpdated: (d: UserSettingsData) => void;
}) {
  const [displayName, setDisplayName] = useState(data.displayName ?? "");
  const [passwordOpen, setPasswordOpen] = useState(false);

  useEffect(() => {
    setDisplayName(data.displayName ?? "");
  }, [data.displayName]);

  return (
    <div className="settings-section motion-list">
      <SettingsSectionHeader title="Account" />

      <ProfileAvatarEditor
        layout="hero"
        userId={userId}
        email={data.email}
        displayName={displayName}
        profilePictureUrl={data.profilePictureUrl}
        onUpdated={onUpdated}
      />

      <div className="account-display-name-wrap">
        <input
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          onBlur={() => {
            const v = displayName.trim() || null;
            if (v !== (data.displayName ?? null)) {
              void patchOptimistic("displayName", v, { displayName: v }).then((ok) => {
                if (ok) onUpdated({ ...data, displayName: v });
              });
            }
          }}
          placeholder="Display name"
          aria-label="Display name"
          className="account-display-name-input settings-field w-full max-w-[16rem] px-3 py-2 text-center text-sm"
        />
      </div>

      <SettingsSectionBody>
        <SettingsRow label="Time zone" description="Used for date and time in assistant context.">
          <SettingsDropdown
            value={data.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}
            options={timezoneOptions()}
            menuMinWidth={240}
            menuMaxHeight={320}
            ariaLabel="Time zone"
            onChange={(v) => void patchOptimistic("timezone", v, { timezone: v })}
          />
        </SettingsRow>
        <SettingsRow
          label="Confirm before deleting chats"
          description="When off, chats are deleted immediately without a confirmation dialog."
        >
          <SettingsSwitch
            checked={data.confirmBeforeDeleteChats}
            onClick={() => {
              const v = !data.confirmBeforeDeleteChats;
              void patchOptimistic("confirmBeforeDeleteChats", v, { confirmBeforeDeleteChats: v });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Password">
          <button
            type="button"
            className="settings-button settings-button-secondary"
            onClick={() => setPasswordOpen(true)}
          >
            Update password
          </button>
        </SettingsRow>
      </SettingsSectionBody>

      <UpdatePasswordModal
        open={passwordOpen}
        onClose={() => setPasswordOpen(false)}
        onSubmit={async (currentPassword, newPassword) => {
          const result = await patch({ currentPassword, newPassword });
          return result !== null;
        }}
      />
    </div>
  );
}
