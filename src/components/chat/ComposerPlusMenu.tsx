"use client";

import {
  GlobeIcon,
  PaperclipIcon,
  PlusIcon,
  ResearchBookIcon,
} from "@/components/ui/ComposerIcons";
import type { ArmWebSearchMode, WebSearchMode } from "@/lib/web-search-mode";
import { useEffect, useState, type RefObject } from "react";

type ComposerPlusMenuProps = {
  plusMenuRef: RefObject<HTMLDivElement | null>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  plusMenuOpen: boolean;
  onPlusMenuToggle: () => void;
  onPlusMenuClose: () => void;
  onPickFiles: (e: React.ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  webSearchEnabled: boolean;
  armWebSearchMode: ArmWebSearchMode;
  armDeepResearch: boolean;
  onArmWebSearchModeChange: (next: ArmWebSearchMode) => void;
  onArmDeepResearchChange: (next: boolean) => void;
  plusButtonClassName?: string;
};

function ChevronRightSm({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ComposerPlusMenu({
  plusMenuRef,
  fileInputRef,
  plusMenuOpen,
  onPlusMenuToggle,
  onPlusMenuClose,
  onPickFiles,
  disabled,
  webSearchEnabled,
  armWebSearchMode,
  armDeepResearch,
  onArmWebSearchModeChange,
  onArmDeepResearchChange,
  plusButtonClassName = "composer-plus-btn composer-round-button flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--foreground)] hover:bg-[var(--popover-hover)] disabled:opacity-40",
}: ComposerPlusMenuProps) {
  const [webSearchSubmenuOpen, setWebSearchSubmenuOpen] = useState(false);

  useEffect(() => {
    if (!plusMenuOpen) setWebSearchSubmenuOpen(false);
  }, [plusMenuOpen]);

  function selectWebSearchMode(mode: WebSearchMode) {
    onArmWebSearchModeChange(mode);
    setWebSearchSubmenuOpen(false);
    onPlusMenuClose();
  }

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="*/*"
        className="hidden"
        onChange={onPickFiles}
      />
      <div className="relative shrink-0" ref={plusMenuRef}>
        <button
          type="button"
          onClick={onPlusMenuToggle}
          disabled={disabled}
          className={plusButtonClassName}
          aria-expanded={plusMenuOpen}
          aria-haspopup="menu"
          aria-label="Attach or tools"
        >
          <PlusIcon className="h-5 w-5 shrink-0" />
        </button>
        {plusMenuOpen ? (
          <div
            className="absolute bottom-full left-0 z-50 mb-2 min-w-[200px] overflow-visible rounded-xl border border-[var(--sidebar-border)] bg-[var(--popover)] py-1 shadow-xl motion-slide-down"
            role="menu"
          >
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
              onClick={() => {
                onPlusMenuClose();
                fileInputRef.current?.click();
              }}
            >
              <PaperclipIcon className="h-[18px] w-[18px] shrink-0 text-[var(--muted)]" />
              Add files
            </button>
            {webSearchEnabled ? (
              <>
                <div className="mx-2 h-px bg-[var(--sidebar-border)]" aria-hidden />
                <div className="relative">
                  <button
                    type="button"
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={webSearchSubmenuOpen}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                    onClick={() => setWebSearchSubmenuOpen((o) => !o)}
                  >
                    <GlobeIcon className="h-[18px] w-[18px] shrink-0 text-[var(--muted)]" />
                    Web search
                    {armWebSearchMode ? (
                      <span className="ml-auto text-xs font-medium text-[var(--foreground)]">
                        {armWebSearchMode === "detailed" ? "Detailed" : "Normal"}
                      </span>
                    ) : (
                      <ChevronRightSm className="ml-auto shrink-0 text-[var(--muted)]" />
                    )}
                  </button>
                  {webSearchSubmenuOpen ? (
                    <div
                      className="absolute bottom-0 left-full z-10 ml-1 min-w-[168px] overflow-hidden rounded-xl border border-[var(--sidebar-border)] bg-[var(--popover)] py-1 shadow-xl"
                      role="menu"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        className="flex w-full px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                        onClick={() => selectWebSearchMode("normal")}
                      >
                        Normal Search
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="flex w-full px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                        onClick={() => selectWebSearchMode("detailed")}
                      >
                        Detailed Search
                      </button>
                    </div>
                  ) : null}
                </div>
                <div className="mx-2 h-px bg-[var(--sidebar-border)]" aria-hidden />
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                  onClick={() => {
                    onArmDeepResearchChange(!armDeepResearch);
                    onPlusMenuClose();
                  }}
                >
                  <ResearchBookIcon className="h-[18px] w-[18px] shrink-0 text-[var(--muted)]" />
                  Research
                  {armDeepResearch ? (
                    <span className="ml-auto text-xs font-medium text-[var(--foreground)]">On</span>
                  ) : null}
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
