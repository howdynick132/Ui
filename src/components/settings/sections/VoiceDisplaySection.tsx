"use client";

import { applyDisplayPreferences } from "@/lib/apply-display-preferences";
import {
  SettingsDropdown,
  SettingsRow,
  SettingsSectionBody,
  SettingsSectionHeader,
  SettingsSwitch,
} from "@/components/settings/SettingsPrimitives";
import type { useUserSettings } from "@/components/settings/useUserSettings";
import type { ThemeName } from "@/lib/theme";
import type { UserSettingsData } from "@/lib/user-settings-types";

export function VoiceDisplaySection({
  data,
  patch,
  patchOptimistic,
  onResolvedThemeChange,
}: {
  data: UserSettingsData;
  patch: ReturnType<typeof useUserSettings>["patch"];
  patchOptimistic: ReturnType<typeof useUserSettings>["patchOptimistic"];
  onResolvedThemeChange: (t: ThemeName) => void;
}) {
  return (
    <div className="settings-section motion-list">
      <SettingsSectionHeader title="Voice & Display" />
      <SettingsSectionBody>
        <SettingsRow label="Appearance">
          <SettingsDropdown
            value={(data.theme ?? "system") as "light" | "dark" | "system"}
            options={[
              { value: "system", label: "System" },
              { value: "dark", label: "Dark" },
              { value: "light", label: "Light" },
            ]}
            ariaLabel="Appearance"
            onChange={(v) => {
              void patch({ theme: v }, "theme").then((next) => {
                if (next) {
                  applyDisplayPreferences(next);
                  onResolvedThemeChange(next.resolvedTheme);
                }
              });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Text size">
          <SettingsDropdown
            value={data.textSize}
            options={[
              { value: "small", label: "Small" },
              { value: "normal", label: "Normal" },
              { value: "large", label: "Large" },
            ]}
            ariaLabel="Text size"
            onChange={(v) => {
              void patchOptimistic("textSize", v, { textSize: v });
              applyDisplayPreferences({ ...data, textSize: v });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Chat density">
          <SettingsDropdown
            value={data.chatDensity}
            options={[
              { value: "comfortable", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ]}
            ariaLabel="Chat density"
            onChange={(v) => {
              void patchOptimistic("chatDensity", v, { chatDensity: v });
              applyDisplayPreferences({ ...data, chatDensity: v });
            }}
          />
        </SettingsRow>
        <SettingsRow
          label="Sound effects"
          description="Play a subtle chime when a reply finishes."
        >
          <SettingsSwitch
            checked={data.soundEffects}
            onClick={() => {
              const v = !data.soundEffects;
              void patchOptimistic("soundEffects", v, { soundEffects: v });
            }}
          />
        </SettingsRow>
      </SettingsSectionBody>
    </div>
  );
}
