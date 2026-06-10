"use client";

import {
  SettingsRow,
  SettingsSectionBody,
  SettingsSectionHeader,
  SettingsSwitch,
} from "@/components/settings/SettingsPrimitives";
import type { useUserSettings } from "@/components/settings/useUserSettings";
import { ensureNotificationPermission } from "@/lib/notification-service";
import type { UserSettingsData } from "@/lib/user-settings-types";

export function NotificationsSection({
  data,
  patchOptimistic,
}: {
  data: UserSettingsData;
  patchOptimistic: ReturnType<typeof useUserSettings>["patchOptimistic"];
}) {
  return (
    <div className="settings-section motion-list">
      <SettingsSectionHeader title="Notifications" />
      <SettingsSectionBody>
        <SettingsRow label="Reply finished">
          <SettingsSwitch
            checked={data.notifyReplyFinished}
            onClick={() => {
              const v = !data.notifyReplyFinished;
              if (v) void ensureNotificationPermission();
              void patchOptimistic("notifyReplyFinished", v, { notifyReplyFinished: v });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Download / model ready">
          <SettingsSwitch
            checked={data.notifyDownloadReady}
            onClick={() => {
              const v = !data.notifyDownloadReady;
              if (v) void ensureNotificationPermission();
              void patchOptimistic("notifyDownloadReady", v, { notifyDownloadReady: v });
            }}
          />
        </SettingsRow>
        {data.isAdmin ? (
          <SettingsRow
            label="Server needs attention"
            description="Alerts for storage, sign-in issues, and system problems. Opens the admin area when clicked."
          >
            <SettingsSwitch
              checked={data.notifyServerAttention}
              onClick={() => {
                const v = !data.notifyServerAttention;
                if (v) void ensureNotificationPermission();
                void patchOptimistic("notifyServerAttention", v, { notifyServerAttention: v });
              }}
            />
          </SettingsRow>
        ) : null}
      </SettingsSectionBody>
    </div>
  );
}
