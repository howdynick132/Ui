"use client";

import type { ReactNode } from "react";
import { CloseIcon, GlobeIcon, ResearchBookIcon } from "@/components/ui/ComposerIcons";
import type { ArmWebSearchMode } from "@/lib/web-search-mode";

type ComposerToolChipsProps = {
  webSearchEnabled: boolean;
  armWebSearchMode: ArmWebSearchMode;
  armDeepResearch: boolean;
  onArmWebSearchModeChange: (next: ArmWebSearchMode) => void;
  onArmDeepResearchChange: (next: boolean) => void;
};

function ComposerToolChip({
  label,
  labelShort,
  icon,
  onDismiss,
  className,
}: {
  label: string;
  labelShort?: string;
  icon: ReactNode;
  onDismiss: () => void;
  className: string;
}) {
  return (
    <button
      type="button"
      aria-label={`${label} on for next message. Click to remove.`}
      title={`${label} — click to remove`}
      onClick={onDismiss}
      className={`composer-tool-chip group ${className}`}
    >
      <span className="composer-tool-chip-icon-wrap relative h-[17px] w-[17px] shrink-0" aria-hidden>
        <span className="composer-tool-chip-icon-default absolute inset-0 transition-opacity group-hover:opacity-0">
          {icon}
        </span>
        <CloseIcon className="composer-tool-chip-icon-close absolute inset-0 opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
      <span className="composer-tool-chip-label hidden sm:inline">{label}</span>
      {labelShort ? (
        <span className="composer-tool-chip-label sm:hidden">{labelShort}</span>
      ) : (
        <span className="composer-tool-chip-label sm:hidden">{label}</span>
      )}
    </button>
  );
}

export function ComposerToolChips({
  webSearchEnabled,
  armWebSearchMode,
  armDeepResearch,
  onArmWebSearchModeChange,
  onArmDeepResearchChange,
}: ComposerToolChipsProps) {
  if (!webSearchEnabled || (!armWebSearchMode && !armDeepResearch)) {
    return null;
  }

  return (
    <div className="composer-tool-chips flex min-w-0 items-center gap-1">
      {armWebSearchMode ? (
        <ComposerToolChip
          label={armWebSearchMode === "detailed" ? "Detailed search" : "Search"}
          labelShort={armWebSearchMode === "detailed" ? "Detailed" : "Search"}
          icon={<GlobeIcon className="h-[17px] w-[17px]" />}
          onDismiss={() => onArmWebSearchModeChange(null)}
          className="composer-tool-chip--search"
        />
      ) : null}
      {armDeepResearch ? (
        <ComposerToolChip
          label="Deep research"
          labelShort="Research"
          icon={<ResearchBookIcon className="h-[17px] w-[17px]" />}
          onDismiss={() => onArmDeepResearchChange(false)}
          className="composer-tool-chip--research"
        />
      ) : null}
    </div>
  );
}
