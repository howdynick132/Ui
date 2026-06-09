"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type {
  AdminSettingsSaveApi,
  RegisterAdminSettingsSave,
} from "@/components/admin/admin-settings-save-types";
import { AdminConnectionsPanel } from "@/components/admin/AdminConnectionsPanel";
import { AdminGeneralSettings } from "@/components/admin/AdminGeneralSettings";
import { AdminModelsPanel } from "@/components/admin/AdminModelsPanel";
import { AdminSystemSettings } from "@/components/admin/AdminSystemSettings";
import { AdminWebSearchPanel } from "@/components/admin/AdminWebSearchPanel";
import {
  IconCloud,
  IconCpu,
  IconDatabase,
  IconGear,
  IconGlobe,
  IconSearch,
} from "@/components/settings-icons";
import { sectionSearchMatches } from "@/lib/settings-nav-search";

type Sub = "general" | "connections" | "models" | "web-search" | "system";

function isSub(v: string | null): v is Sub {
  return (
    v === "general" ||
    v === "connections" ||
    v === "models" ||
    v === "web-search" ||
    v === "system"
  );
}

const SUBS: {
  id: Sub;
  label: string;
  Icon: typeof IconGear;
  /** Words and phrases from this section’s UI (lowercase) for content-aware sidebar search. */
  searchText: string;
}[] = [
  {
    id: "general",
    label: "General",
    Icon: IconGear,
    searchText:
      "general admin repetition loop protection stops streaming automatically when the model looks stuck repeating the same text runaway generations burn compute system prompt global every user chats personalization settings configuration turn on turn off",
  },
  {
    id: "system",
    label: "System",
    Icon: IconCpu,
    searchText:
      "system model context on first ui-driven use of a model the app measures memory at a small context window estimates a safe context size within fixed vram and ram budgets profiles stored per model and ollama base url automatically decide model context when off calibration still runs on first start manual context length applied to ui-launched ollama requests 512 128000 warning manual context can overload gpu memory cause crashes delete all model calibrations removes stored per-model profiles concurrency maximum number of chats that can stream a model response at the same time ollama model memory keep loaded unloading idle weights chat streaming web search deep research titles smart search calibration probes daily scheduled reboot reboot once per day local time clock shutdown commands permissions",
  },
  {
    id: "connections",
    label: "Connections",
    Icon: IconCloud,
    searchText:
      "connections connection ollama api the application connects to ollama using the server base url from the environment OLLAMA_BASE_URL admin model operations effective url instance same",
  },
  {
    id: "models",
    label: "Models",
    Icon: IconDatabase,
    searchText:
      "models model list install pull download delete queueing active downloads recent activity search models refresh loaded idle parameter size cancel job manifest model:tag model selector toggle hide show selectors pickers",
  },
  {
    id: "web-search",
    label: "Web Search",
    Icon: IconGlobe,
    searchText:
      "web search web-search searxng searx optional self-hosted instance project scripts users turn on search per message from the chat composer when this is enabled connection status connected not reachable latency refresh status web search in chat when off the web search option is hidden from all users enabled disabled how many results more results can mean slower replies less normal more amount region automatic manual choose region automatic uses searxng defaults manual picks a language hint for search english us uk german french spanish japanese safe search filters adult content in search engines that support it off moderate strict searxng address default is this machine on port 8000 only local or private network urls are allowed",
  },
];

function AdminSettingsContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const [sub, setSub] = useState<Sub>(() => (isSub(tabParam) ? tabParam : "general"));
  const [navQuery, setNavQuery] = useState("");

  const saveSlotRef = useRef<AdminSettingsSaveApi | null>(null);
  const [, bumpSaveSlot] = useReducer((n: number) => n + 1, 0);
  const registerSave = useCallback<RegisterAdminSettingsSave>((api) => {
    saveSlotRef.current = api;
    bumpSaveSlot();
  }, []);

  const [saving, setSaving] = useState(false);
  const [footerError, setFooterError] = useState<string | null>(null);
  const [showSaved, setShowSaved] = useState(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showSaveFooter = sub === "general" || sub === "system" || sub === "web-search";

  useEffect(() => {
    setFooterError(null);
    setShowSaved(false);
  }, [sub]);

  useEffect(() => {
    if (!showSaved) return;
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => {
      setShowSaved(false);
      savedTimerRef.current = null;
    }, 2500);
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, [showSaved]);

  useEffect(() => {
    const t = searchParams.get("tab");
    if (isSub(t)) {
      queueMicrotask(() => setSub(t));
    }
  }, [searchParams]);

  const selectSub = useCallback(
    (next: Sub) => {
      setSub(next);
      router.replace(`${pathname}?tab=${next}`, { scroll: false });
    },
    [router, pathname]
  );

  const filteredSubs = useMemo(() => {
    return SUBS.filter((s) => sectionSearchMatches(`${s.label} ${s.searchText}`, navQuery));
  }, [navQuery]);

  async function onSaveClick() {
    if (!saveSlotRef.current) return;
    setSaving(true);
    setFooterError(null);
    setShowSaved(false);
    const r = await saveSlotRef.current.save();
    setSaving(false);
    if (r.ok) setShowSaved(true);
    else setFooterError(r.error ?? "Save failed");
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        <aside className="flex w-full shrink-0 flex-col border-b border-[var(--sidebar-border)] md:w-[min(100%,280px)] md:border-b-0 md:border-r">
          <div className="border-b border-[var(--sidebar-border)] px-2 py-3 md:border-b-0 md:px-2 md:py-4">
            <h2 className="px-2 text-lg font-semibold text-[var(--foreground)]">Settings</h2>
            <div className="mt-3 flex items-center gap-2 rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2">
              <IconSearch className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden />
              <input
                value={navQuery}
                onChange={(e) => setNavQuery(e.target.value)}
                placeholder="Search"
                aria-label="Search settings sections"
                className="min-w-0 flex-1 bg-transparent text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] outline-none"
              />
            </div>
          </div>
          <nav className="flex gap-1 overflow-x-auto px-2 py-2 [-ms-overflow-style:none] [scrollbar-width:none] md:mt-3 md:flex-col md:overflow-y-auto md:overflow-x-visible md:px-2 md:py-0 [&::-webkit-scrollbar]:hidden">
            {filteredSubs.length === 0 ? (
              <p className="shrink-0 px-3 py-2 text-sm text-[var(--muted)]">No matches</p>
            ) : (
              filteredSubs.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectSub(id)}
                  className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition md:mb-0.5 md:w-full ${
                    sub === id
                      ? "font-semibold text-[var(--foreground)]"
                      : "text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 md:h-[18px] md:w-[18px]" />
                  {label}
                </button>
              ))
            )}
          </nav>
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            {sub === "general" ? <AdminGeneralSettings registerSave={registerSave} /> : null}
            {sub === "system" ? <AdminSystemSettings registerSave={registerSave} /> : null}
            {sub === "connections" ? <AdminConnectionsPanel /> : null}
            {sub === "models" ? <AdminModelsPanel /> : null}
            {sub === "web-search" ? <AdminWebSearchPanel registerSave={registerSave} /> : null}
          </div>
          {showSaveFooter ? (
            <div className="flex shrink-0 items-center gap-4 border-t border-[var(--sidebar-border)] bg-[var(--background)] px-6 py-4">
              <div className="min-w-0 flex-1 text-sm">
                {footerError ? <span className="text-[var(--error-fg)]">{footerError}</span> : null}
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {showSaved ? (
                  <span className="text-sm text-[var(--muted)]" role="status">
                    saved
                  </span>
                ) : null}
                <button
                  type="button"
                  disabled={saving || !saveSlotRef.current}
                  onClick={() => void onSaveClick()}
                  className="rounded-full bg-[var(--foreground)] px-5 py-2 text-sm font-semibold text-[var(--background)] disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function AdminSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full items-center justify-center text-sm text-[var(--muted)]">Loading…</div>
      }
    >
      <AdminSettingsContent />
    </Suspense>
  );
}
