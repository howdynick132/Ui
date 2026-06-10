"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MemoryManageModal } from "@/components/MemoryManageModal";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { ModalShell } from "@/components/ui/ModalShell";
import { RadixIcon } from "@/components/ui/RadixIcon";
import { Skeleton } from "@/components/ui/Skeleton";
import { useShellUser } from "@/contexts/shell-user-context";
import { useUserSettingsContext } from "@/contexts/user-settings-context";
import { applyDisplayPreferences } from "@/lib/apply-display-preferences";
import { readResponseJson } from "@/lib/read-response-json";
import { sectionSearchMatches } from "@/lib/settings-nav-search";
import type { ThemeName } from "@/lib/theme";
import type { UserSettingsData } from "@/lib/user-settings-types";
import { FadeFlashMessage } from "./FadeFlashMessage";
import { AccountSection } from "./sections/AccountSection";
import { AboutSection } from "./sections/AboutSection";
import { ChatSection } from "./sections/ChatSection";
import { DataSection } from "./sections/DataSection";
import { MemorySection } from "./sections/MemorySection";
import { NotificationsSection } from "./sections/NotificationsSection";
import { SearchSection } from "./sections/SearchSection";
import { VoiceDisplaySection } from "./sections/VoiceDisplaySection";
import { SETTINGS_NAV, SettingsNavIcon, type SettingsSectionId } from "./settings-nav";
import { useUserSettings } from "./useUserSettings";

export function SettingsModal({
  open,
  onClose,
  onResolvedThemeChange,
}: {
  open: boolean;
  onClose: () => void;
  onResolvedThemeChange: (t: ThemeName) => void;
}) {
  const shellUser = useShellUser();
  const settingsCtx = useUserSettingsContext();
  const [section, setSection] = useState<SettingsSectionId>("account");
  const [navQuery, setNavQuery] = useState("");
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [savedFlashKey, setSavedFlashKey] = useState(0);

  const settingsCtxRef = useRef(settingsCtx);
  settingsCtxRef.current = settingsCtx;

  const syncToApp = useCallback((next: UserSettingsData) => {
    settingsCtxRef.current?.updateLocal(next);
    setSavedFlashKey((k) => k + 1);
  }, []);

  const { data, loading, error, load, patch, patchOptimistic, applySnapshot, setError } =
    useUserSettings({
      onResolvedThemeChange: (t) => {
        onResolvedThemeChange(t);
      },
      onSaved: syncToApp,
    });

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSavedFlashKey(0);
    void load();
  }, [open, load, setError]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      try {
        const mRes = await fetch("/api/ollama/models");
        const mj = await readResponseJson(mRes, {} as { models?: { name: string }[] | string[] });
        if (!cancelled && mRes.ok) {
          const raw = mj.models ?? [];
          setModels(raw.map((m) => (typeof m === "string" ? m : m.name)).filter(Boolean));
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  const filteredNav = useMemo(
    () => SETTINGS_NAV.filter((n) => sectionSearchMatches(`${n.label} ${n.searchText}`, navQuery)),
    [navQuery]
  );

  function handleUpdated(next: UserSettingsData) {
    applySnapshot(next);
    applyDisplayPreferences(next);
    onResolvedThemeChange(next.resolvedTheme);
  }

  if (!open || typeof document === "undefined") return null;

  const userId = shellUser?.id ?? "";

  return createPortal(
    <>
      <ModalShell
        open={open}
        onClose={onClose}
        tier="high"
        disableEscape={memoryOpen}
        aria-label="Settings"
        className="p-3 sm:p-4"
        panelClassName="settings-modal-shell relative flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-visible outline-none md:h-[min(720px,92dvh)]"
      >
        <ModalCloseButton placement="floating" onClick={onClose} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:flex-row">
        <div className="settings-sidebar flex w-full shrink-0 flex-col border-b border-[var(--sidebar-border)] md:w-[min(100%,245px)] md:border-b-0 md:border-r">
          <div className="border-b border-[var(--sidebar-border)] px-4 py-4 md:border-b-0">
            <div className="flex items-center justify-between gap-3">
              <h2 className="settings-panel-title min-w-0">Settings</h2>
              <ModalCloseButton placement="inline" onClick={onClose} />
            </div>
            <div className="mt-3 flex items-center gap-2 rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2">
              <RadixIcon name="magnifying-glass" className="h-4 w-4 opacity-60" />
              <input
                value={navQuery}
                onChange={(e) => setNavQuery(e.target.value)}
                placeholder="Search"
                className="min-w-0 flex-1 bg-transparent text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] outline-none"
              />
            </div>
          </div>
          <nav className="flex gap-1 overflow-x-auto px-2 py-2 [-ms-overflow-style:none] [scrollbar-width:none] md:min-h-0 md:flex-1 md:flex-col md:overflow-y-auto md:py-2 [&::-webkit-scrollbar]:hidden">
            {filteredNav.length === 0 ? (
              <p className="px-3 py-4 text-sm text-[var(--muted)]">No matching settings</p>
            ) : (
              filteredNav.map(({ id, label, icon }) => {
                const active = section === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSection(id)}
                    className={`settings-nav-button flex shrink-0 items-center gap-2 px-3 py-2.5 text-left text-sm md:mb-0.5 md:w-full ${
                      active
                        ? "bg-[var(--surface-hover)] font-semibold text-[var(--foreground)]"
                        : "text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    <SettingsNavIcon name={icon} active={active} />
                    {label}
                  </button>
                );
              })
            )}
          </nav>
        </div>

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
            {!data && !loading && error ? (
              <div className="space-y-3">
                <h2 className="settings-panel-title">Settings</h2>
                <p className="text-sm text-[var(--error-fg)]">{error}</p>
                <button type="button" onClick={() => void load()} className="settings-button settings-button-secondary">
                  Retry
                </button>
              </div>
            ) : !data ? (
              <div className="space-y-4">
                <Skeleton className="h-7 w-32" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-3/4" />
              </div>
            ) : section === "account" ? (
              <AccountSection
                data={data}
                userId={userId}
                patch={patch}
                patchOptimistic={patchOptimistic}
                onUpdated={handleUpdated}
              />
            ) : section === "chat" ? (
              <ChatSection data={data} models={models} patchOptimistic={patchOptimistic} />
            ) : section === "memory" ? (
              <MemorySection
                data={data}
                patchOptimistic={patchOptimistic}
                onOpenManage={() => setMemoryOpen(true)}
              />
            ) : section === "data" ? (
              <DataSection />
            ) : section === "search" ? (
              <SearchSection data={data} patchOptimistic={patchOptimistic} />
            ) : section === "voice-display" ? (
              <VoiceDisplaySection
                data={data}
                patch={patch}
                patchOptimistic={patchOptimistic}
                onResolvedThemeChange={onResolvedThemeChange}
              />
            ) : section === "notifications" ? (
              <NotificationsSection data={data} patchOptimistic={patchOptimistic} />
            ) : (
              <AboutSection data={data} />
            )}
          </div>
          {data && error ? (
            <div className="shrink-0 border-t border-[var(--sidebar-border)] px-5 py-3 sm:px-7">
              <p className="text-sm text-[var(--error-fg)]">{error}</p>
            </div>
          ) : null}
          {data ? <FadeFlashMessage message="Saved" flashKey={savedFlashKey} /> : null}
        </div>
        </div>
      </ModalShell>
      <MemoryManageModal open={memoryOpen} onClose={() => setMemoryOpen(false)} />
    </>,
    document.body
  );
}
