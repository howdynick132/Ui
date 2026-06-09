"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { readResponseJson } from "@/lib/read-response-json";
import { sectionSearchMatches } from "@/lib/settings-nav-search";
import type { ThemeName } from "@/lib/theme";
import { MemoryManageModal } from "./MemoryManageModal";
import { IconGear, IconInfo, IconSearch, IconSmile } from "./settings-icons";
import { ModalShell } from "@/components/ui/ModalShell";
import { Switch } from "@/components/ui/Switch";
import { Toast } from "@/components/ui/Toast";
import { Skeleton } from "@/components/ui/Skeleton";

type SectionId = "general" | "personalization" | "about";

type WebSearchFrequency = "less" | "normal" | "often";

type SettingsData = {
  email: string;
  displayName: string | null;
  defaultModel: string | null;
  theme: string | null;
  systemPrompt: string | null;
  memoryEnabled: boolean;
  webSearchAutonomy: boolean;
  webSearchFrequency: WebSearchFrequency;
  resolvedTheme: ThemeName;
  webSearchEnabled?: boolean;
};

const FREQUENCY_OPTIONS: { value: WebSearchFrequency; label: string }[] = [
  { value: "less", label: "Less" },
  { value: "normal", label: "Normal" },
  { value: "often", label: "Often" },
];

const NAV: { id: SectionId; label: string; Icon: typeof IconGear; searchText: string }[] = [
  {
    id: "general",
    label: "General",
    Icon: IconGear,
    searchText:
      "general theme dark light account user display name default model change password current new password apply save together with the rest of your settings",
  },
  {
    id: "personalization",
    label: "Personalization",
    Icon: IconSmile,
    searchText:
      "personalization system prompt applied to your chats only together with the global prompt if any and chat history enter system prompt here memory personalize your interactions with llms adding memories through the manage button helpful tailored toggle save web search autonomy automatic frequency less normal often",
  },
  {
    id: "about",
    label: "About",
    Icon: IconInfo,
    searchText: "about this application local chat interface storage local server",
  },
];

function SettingsRow({
  label,
  description,
  children,
  align = "center",
}: {
  label: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  align?: "center" | "start";
}) {
  return (
    <div className={`settings-row ${align === "start" ? "items-start" : ""}`}>
      <div className="min-w-0">
        <div className="settings-label">{label}</div>
        {description ? <div className="settings-help">{description}</div> : null}
      </div>
      <div className="settings-row-action">{children}</div>
    </div>
  );
}

function SettingsSwitch({
  checked,
  onClick,
}: {
  checked: boolean;
  onClick: () => void;
}) {
  return <Switch checked={checked} onClick={onClick} aria-label="Toggle setting" />;
}

function SettingsSegmentedControl<T extends string>({
  value,
  options,
  onChange,
  disabled,
  ariaLabel,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`settings-segmented ${disabled ? "settings-segmented-disabled" : ""}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(opt.value)}
            className={`settings-segmented-option ${active ? "settings-segmented-option-active" : ""}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function SettingsModal({
  open,
  onClose,
  onResolvedThemeChange,
}: {
  open: boolean;
  onClose: () => void;
  onResolvedThemeChange: (t: ThemeName) => void;
}) {
  const [section, setSection] = useState<SectionId>("general");
  const [navQuery, setNavQuery] = useState("");
  const [data, setData] = useState<SettingsData | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [memoryOpen, setMemoryOpen] = useState(false);

  const [theme, setTheme] = useState<ThemeName>("dark");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [defaultModel, setDefaultModel] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [memoryEnabled, setMemoryEnabled] = useState(false);
  const [webSearchAutonomy, setWebSearchAutonomy] = useState(false);
  const [webSearchFrequency, setWebSearchFrequency] = useState<WebSearchFrequency>("normal");

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showSaved, setShowSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      const [sRes, mRes] = await Promise.all([fetch("/api/settings"), fetch("/api/ollama/models")]);
      const s = await readResponseJson(sRes, {} as SettingsData & {
        error?: string;
        webSearchEnabled?: boolean;
      });
      if (!sRes.ok) {
        setError(s.error ?? "Could not load settings");
        return;
      }
      setData({
        email: s.email,
        displayName: s.displayName ?? null,
        defaultModel: s.defaultModel ?? null,
        theme: s.theme,
        systemPrompt: s.systemPrompt ?? null,
        memoryEnabled: s.memoryEnabled === true,
        webSearchAutonomy: s.webSearchAutonomy === true,
        webSearchFrequency:
          s.webSearchFrequency === "less" || s.webSearchFrequency === "often"
            ? s.webSearchFrequency
            : "normal",
        resolvedTheme: s.resolvedTheme,
        webSearchEnabled: s.webSearchEnabled === true,
      });
      setDisplayName(s.displayName ?? "");
      setDefaultModel(s.defaultModel ?? "");
      setSystemPrompt(s.systemPrompt ?? "");
      setMemoryEnabled(s.memoryEnabled === true);
      setWebSearchAutonomy(s.webSearchAutonomy === true);
      setWebSearchFrequency(
        s.webSearchFrequency === "less" || s.webSearchFrequency === "often"
          ? s.webSearchFrequency
          : "normal"
      );
      setTheme(s.theme === "light" || s.theme === "dark" ? s.theme : s.resolvedTheme);
      onResolvedThemeChange(s.resolvedTheme);
      const mj = await readResponseJson(mRes, {} as {
        models?: { name: string }[] | string[];
        userDefaultModel?: string | null;
      });
      if (mRes.ok) {
        const raw = mj.models ?? [];
        setModels(raw.map((m) => (typeof m === "string" ? m : m.name)).filter(Boolean));
        setDefaultModel(mj.userDefaultModel ?? "");
      }
    } catch {
      setError("Could not load settings");
    }
  }, [onResolvedThemeChange]);

  useEffect(() => {
    if (!open) return;
    setShowSaved(false);
    setError(null);
    void load();
  }, [open, load]);

  const filteredNav = useMemo(() => {
    return NAV.filter((n) => sectionSearchMatches(`${n.label} ${n.searchText}`, navQuery));
  }, [navQuery]);

  async function saveAll() {
    if (!data) return;
    if (newPassword.length > 0) {
      if (newPassword.length < 8) {
        setError("New password must be at least 8 characters");
        return;
      }
      if (!currentPassword) {
        setError("Current password required to set a new password");
        return;
      }
    }
    setSaving(true);
    setError(null);
    setShowSaved(false);
    try {
      const body: Record<string, unknown> = {
        theme,
        displayName: displayName.trim() || null,
        defaultModel: defaultModel.trim() || null,
        systemPrompt: systemPrompt.trim() || null,
        memoryEnabled,
        webSearchAutonomy,
        webSearchFrequency,
      };
      if (newPassword.length > 0) {
        body.currentPassword = currentPassword;
        body.newPassword = newPassword;
      }
      const r = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = (await r.json()) as SettingsData & { error?: string; webSearchEnabled?: boolean };
      if (!r.ok) {
        setError(j.error ?? "Save failed");
        return;
      }
      setData({
        email: j.email,
        displayName: j.displayName ?? null,
        defaultModel: j.defaultModel ?? null,
        theme: j.theme,
        systemPrompt: j.systemPrompt,
        memoryEnabled: j.memoryEnabled,
        webSearchAutonomy: j.webSearchAutonomy === true,
        webSearchFrequency:
          j.webSearchFrequency === "less" || j.webSearchFrequency === "often"
            ? j.webSearchFrequency
            : "normal",
        resolvedTheme: j.resolvedTheme,
        webSearchEnabled: j.webSearchEnabled === true,
      });
      onResolvedThemeChange(j.resolvedTheme);
      setCurrentPassword("");
      setNewPassword("");
      setShowSaved(true);
    } catch {
      setError("Network error");
    } finally {
      setSaving(false);
    }
  }

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <>
      <ModalShell
        open={open}
        onClose={onClose}
        tier="high"
        disableEscape={memoryOpen}
        aria-label="Settings"
        className="p-3 sm:p-4"
        panelClassName="settings-modal-shell flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden outline-none md:h-[min(720px,92dvh)] md:flex-row"
      >
          <div className="settings-sidebar flex w-full shrink-0 flex-col border-b border-[var(--sidebar-border)] md:w-[min(100%,245px)] md:border-b-0 md:border-r">
            <div className="border-b border-[var(--sidebar-border)] px-4 py-4 md:border-b-0">
              <h2 className="settings-panel-title">Settings</h2>
              <div className="mt-3 flex items-center gap-2 rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2">
                <IconSearch className="h-4 w-4 shrink-0 text-[var(--muted)]" />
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
                filteredNav.map(({ id, label, Icon }) => {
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
                      <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-[var(--foreground)]" : ""}`} />
                      {label}
                    </button>
                  );
                })
              )}
            </nav>
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
              {!data ? (
                error ? (
                  <div className="space-y-3">
                    <h2 className="settings-panel-title">Settings</h2>
                    <p className="text-sm text-[var(--error-fg)]">{error}</p>
                    <button
                      type="button"
                      onClick={() => void load()}
                      className="settings-button settings-button-secondary"
                    >
                      Retry
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <Skeleton className="h-7 w-32" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-3/4" />
                  </div>
                )
              ) : section === "general" ? (
                <div className="settings-section motion-list">
                  <h2 className="settings-panel-title">General</h2>
                  <div className="mt-6 border-t border-[var(--sidebar-border)]">
                    <SettingsRow label="Theme">
                      <select
                        value={theme}
                        onChange={(e) => setTheme(e.target.value as ThemeName)}
                        className="settings-field w-full max-w-[220px] px-3 py-2 text-sm sm:w-auto"
                      >
                        <option value="dark">Dark</option>
                        <option value="light">Light</option>
                      </select>
                    </SettingsRow>
                    <SettingsRow label="User">
                      <span className="min-w-0 break-all text-right text-sm text-[var(--foreground)]">{data.email}</span>
                    </SettingsRow>
                    <SettingsRow label="Display name">
                      <input
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="settings-field w-full px-3 py-2 text-sm sm:w-[18rem]"
                      />
                    </SettingsRow>
                    <SettingsRow label="Default model">
                      <select
                        value={defaultModel}
                        onChange={(e) => setDefaultModel(e.target.value)}
                        className="settings-field w-full px-3 py-2 text-sm sm:w-[18rem]"
                      >
                        <option value="">(none)</option>
                        {models.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </SettingsRow>
                    <SettingsRow
                      label="Current password"
                      description="Required only when setting a new password."
                    >
                      <input
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="settings-field w-full px-3 py-2 text-sm sm:w-[18rem]"
                      />
                    </SettingsRow>
                    <SettingsRow
                      label="New password"
                      description="Use Save below to apply password changes with the rest of your settings."
                    >
                      <input
                        type="password"
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="settings-field w-full px-3 py-2 text-sm sm:w-[18rem]"
                      />
                    </SettingsRow>
                  </div>
                </div>
              ) : section === "personalization" ? (
                <div className="settings-section motion-list">
                  <h2 className="settings-panel-title">Personalization</h2>
                  <div className="mt-6 border-t border-[var(--sidebar-border)]">
                    <SettingsRow
                      label="System prompt"
                      description="Applied to your chats only, together with the global prompt and chat history."
                      align="start"
                    >
                      <textarea
                        value={systemPrompt}
                        onChange={(e) => setSystemPrompt(e.target.value)}
                        rows={8}
                        placeholder="Enter system prompt here"
                        className="settings-field min-h-40 w-full resize-y px-3 py-3 text-sm placeholder:text-[var(--muted)] sm:w-[26rem]"
                      />
                    </SettingsRow>
                    <SettingsRow
                      label="Memory"
                      description="Personalize interactions with saved memories. Toggle changes apply when you click Save."
                    >
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setMemoryOpen(true)}
                          className="settings-button settings-button-secondary"
                        >
                          Manage
                        </button>
                        <SettingsSwitch checked={memoryEnabled} onClick={() => setMemoryEnabled(!memoryEnabled)} />
                      </div>
                    </SettingsRow>
                    <SettingsRow
                      label="Web search autonomy"
                      description={
                        data.webSearchEnabled === false
                          ? "An admin must enable web search before this can take effect."
                          : "Let the assistant search the web automatically when it decides it is needed."
                      }
                    >
                      <SettingsSwitch
                        checked={webSearchAutonomy}
                        onClick={() => setWebSearchAutonomy(!webSearchAutonomy)}
                      />
                    </SettingsRow>
                    <SettingsRow
                      label="Web search frequency"
                      description="Choose how often the assistant can decide to search the web automatically."
                      align="start"
                    >
                      <SettingsSegmentedControl
                        value={webSearchFrequency}
                        options={FREQUENCY_OPTIONS}
                        onChange={setWebSearchFrequency}
                        disabled={!webSearchAutonomy}
                        ariaLabel="Web search frequency"
                      />
                    </SettingsRow>
                  </div>
                </div>
              ) : (
                <div className="settings-section motion-list">
                  <h2 className="settings-panel-title">About</h2>
                  <div className="mt-6 border-t border-[var(--sidebar-border)]">
                    <SettingsRow label="Application">
                      <span className="text-right text-sm text-[var(--foreground)]">Local Chat</span>
                    </SettingsRow>
                    <SettingsRow label="Interface">
                      <span className="text-right text-sm text-[var(--muted)]">Local chat interface</span>
                    </SettingsRow>
                    <SettingsRow label="Storage">
                      <span className="text-right text-sm text-[var(--muted)]">Local server</span>
                    </SettingsRow>
                  </div>
                </div>
              )}
            </div>

            {section === "general" || section === "personalization" ? (
              <div className="flex shrink-0 items-center gap-4 border-t border-[var(--sidebar-border)] bg-[var(--modal-shell)] px-5 py-4 sm:px-7">
                <div className="min-w-0 flex-1 text-sm">
                  {error ? <span className="text-[var(--error-fg)]">{error}</span> : null}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <button
                    type="button"
                    disabled={saving || !data}
                    onClick={() => void saveAll()}
                    className="settings-button settings-button-primary disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>
              </div>
            ) : null}
          </div>
      </ModalShell>
      <Toast message="Settings saved" open={showSaved} onDismiss={() => setShowSaved(false)} />
      <MemoryManageModal open={memoryOpen} onClose={() => setMemoryOpen(false)} />
    </>,
    document.body
  );
}
