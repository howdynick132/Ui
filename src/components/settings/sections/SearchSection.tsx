"use client";

import {
  SettingsDropdown,
  SettingsRow,
  SettingsSectionBody,
  SettingsSectionHeader,
  SettingsSwitch,
} from "@/components/settings/SettingsPrimitives";
import type { useUserSettings } from "@/components/settings/useUserSettings";
import type { UserSettingsData } from "@/lib/user-settings-types";

export function SearchSection({
  data,
  patchOptimistic,
}: {
  data: UserSettingsData;
  patchOptimistic: ReturnType<typeof useUserSettings>["patchOptimistic"];
}) {
  const webSearchOff = data.webSearchEnabled === false;

  return (
    <div className="settings-section motion-list">
      <SettingsSectionHeader title="Search" />
      <SettingsSectionBody>
        <SettingsRow
          label="Web search autonomy"
          description={
            webSearchOff
              ? "An admin must enable web search before this can take effect."
              : "Let the assistant decide when a web search is needed."
          }
        >
          <SettingsSwitch
            checked={data.webSearchAutonomy}
            disabled={webSearchOff}
            onClick={() => {
              const v = !data.webSearchAutonomy;
              void patchOptimistic("webSearchAutonomy", v, { webSearchAutonomy: v });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Search results" description="How many results to fetch per search.">
          <SettingsDropdown
            value={data.searchResultsAmount}
            options={[
              { value: "few", label: "Few" },
              { value: "normal", label: "Normal" },
              { value: "many", label: "Many" },
            ]}
            ariaLabel="Search results"
            onChange={(v) => void patchOptimistic("searchResultsAmount", v, { searchResultsAmount: v })}
          />
        </SettingsRow>
        <SettingsRow label="Always show source links">
          <SettingsSwitch
            checked={data.showSourceLinks}
            onClick={() => {
              const v = !data.showSourceLinks;
              void patchOptimistic("showSourceLinks", v, { showSourceLinks: v });
            }}
          />
        </SettingsRow>
      </SettingsSectionBody>
    </div>
  );
}
