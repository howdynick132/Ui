"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { AdminSettingsSaveResult, RegisterAdminSettingsSave } from "./admin-settings-save-types";

type AppCfg = {
  webSearchEnabled: boolean;
  searxngBaseUrl: string;
  webSearchAmount: string;
  webSearchRegionMode: string;
  webSearchRegion: string | null;
  webSearchSafeSearch: number;
  searxngHealth?: { ok: boolean; latencyMs: number; error?: string };
};

const REGIONS = [
  { value: "en-US", label: "English (US)" },
  { value: "en-GB", label: "English (UK)" },
  { value: "de-DE", label: "German" },
  { value: "fr-FR", label: "French" },
  { value: "es-ES", label: "Spanish" },
  { value: "ja-JP", label: "Japanese" },
] as const;

export function AdminWebSearchPanel({
  registerSave,
}: {
  registerSave?: RegisterAdminSettingsSave;
}) {
  const router = useRouter();
  const [cfg, setCfg] = useState<AppCfg | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/admin/app-config");
    if (!r.ok) return;
    const d = (await r.json()) as AppCfg;
    setCfg(d);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async (): Promise<AdminSettingsSaveResult> => {
    if (!cfg) return { ok: false, error: "Not loaded" };
    try {
      const r = await fetch("/api/admin/app-config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          webSearchEnabled: cfg.webSearchEnabled,
          searxngBaseUrl: cfg.searxngBaseUrl.trim(),
          webSearchAmount: cfg.webSearchAmount,
          webSearchRegionMode: cfg.webSearchRegionMode,
          webSearchRegion: cfg.webSearchRegion,
          webSearchSafeSearch: cfg.webSearchSafeSearch,
        }),
      });
      const j = (await r.json()) as AppCfg & { error?: string };
      if (!r.ok) {
        return { ok: false, error: j.error ?? "Save failed" };
      }
      setCfg(j);
      router.refresh();
      return { ok: true };
    } catch {
      return { ok: false, error: "Network error" };
    }
  }, [cfg, router]);

  useEffect(() => {
    if (!registerSave) return;
    if (!cfg) {
      registerSave(null);
      return;
    }
    registerSave({ save });
    return () => registerSave(null);
  }, [registerSave, cfg, save]);

  if (!cfg) {
    return <p className="text-sm text-[var(--muted)]">Loading…</p>;
  }

  const health = cfg.searxngHealth;

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <h2 className="text-lg font-semibold text-[var(--foreground)]">Web search</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Optional web search uses a self-hosted SearXNG instance (see project scripts). Users can
          turn on search per message from the chat composer when this is enabled.
        </p>
      </div>

      <div className="rounded-xl border border-[var(--sidebar-border)] bg-[var(--inset)] px-4 py-4">
        <div className="text-xs font-semibold uppercase text-[var(--muted)]">
          Connection status
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          {health ? (
            <>
              <span
                className={
                  health.ok ? "font-medium text-emerald-400" : "font-medium text-[var(--error-fg)]"
                }
              >
                {health.ok ? "Connected" : "Not reachable"}
              </span>
              {health.ok ? (
                <span className="text-[var(--muted)]">{health.latencyMs} ms</span>
              ) : null}
              {health.error ? (
                <span className="text-xs text-[var(--muted)]">{health.error}</span>
              ) : null}
            </>
          ) : (
            <span className="text-[var(--muted)]">—</span>
          )}
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-full bg-[var(--surface-hover)] px-3 py-1 text-xs ring-1 ring-[var(--sidebar-border)]"
          >
            Refresh status
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[var(--foreground)]">Web search in chat</div>
          <p className="mt-1 max-w-md text-xs text-[var(--muted)]">
            When off, the web search option is hidden from all users.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.webSearchEnabled}
          aria-label={
            cfg.webSearchEnabled ? "Turn off web search in chat" : "Turn on web search in chat"
          }
          onClick={() =>
            setCfg((c) => (c ? { ...c, webSearchEnabled: !c.webSearchEnabled } : c))
          }
          className={`settings-switch ${
            cfg.webSearchEnabled
              ? "bg-[var(--foreground)]"
              : "bg-[var(--popover)] shadow-[inset_0_0_0_1px_var(--sidebar-border)]"
          }`}
        >
          <span
            className={`settings-switch-thumb ${
              cfg.webSearchEnabled
                ? "translate-x-5 bg-[var(--background)] ring-1 ring-[var(--sidebar-border)]/40"
                : "translate-x-0 bg-[var(--surface)] ring-1 ring-[var(--sidebar-border)]"
            }`}
            aria-hidden
          />
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-sm font-semibold text-[var(--foreground)]">How many results</div>
          <p className="mt-1 max-w-md text-xs text-[var(--muted)]">More results can mean slower replies.</p>
        </div>
        <select
          value={cfg.webSearchAmount}
          onChange={(e) => setCfg((c) => (c ? { ...c, webSearchAmount: e.target.value } : c))}
          className="w-full max-w-[200px] rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-4 py-2 text-sm"
        >
          <option value="less">Less</option>
          <option value="normal">Normal</option>
          <option value="more">More</option>
        </select>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="text-sm font-semibold text-[var(--foreground)]">Region</div>
          <p className="mt-1 max-w-md text-xs text-[var(--muted)]">
            Automatic uses SearXNG defaults. Manual picks a language hint for search.
          </p>
        </div>
        <div className="flex w-full max-w-xs flex-col gap-2 sm:items-end">
          <select
            value={cfg.webSearchRegionMode}
            onChange={(e) => setCfg((c) => (c ? { ...c, webSearchRegionMode: e.target.value } : c))}
            className="w-full rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-4 py-2 text-sm"
          >
            <option value="auto">Automatic</option>
            <option value="manual">Choose region</option>
          </select>
          {cfg.webSearchRegionMode === "manual" ? (
            <select
              value={cfg.webSearchRegion ?? "en-US"}
              onChange={(e) => setCfg((c) => (c ? { ...c, webSearchRegion: e.target.value } : c))}
              className="w-full rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-4 py-2 text-sm"
            >
              {REGIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-sm font-semibold text-[var(--foreground)]">Safe search</div>
          <p className="mt-1 max-w-md text-xs text-[var(--muted)]">Filters adult content in search engines that support it.</p>
        </div>
        <select
          value={String(cfg.webSearchSafeSearch)}
          onChange={(e) =>
            setCfg((c) => (c ? { ...c, webSearchSafeSearch: Number(e.target.value) } : c))
          }
          className="w-full max-w-[200px] rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-4 py-2 text-sm"
        >
          <option value="0">Off</option>
          <option value="1">Moderate</option>
          <option value="2">Strict</option>
        </select>
      </div>

      <div>
        <label className="text-sm font-semibold text-[var(--foreground)]" htmlFor="searx-url">
          SearXNG address
        </label>
        <p className="mt-1 text-xs text-[var(--muted)]">
          Default is this machine on port 8000. Only local or private network URLs are allowed.
        </p>
        <input
          id="searx-url"
          value={cfg.searxngBaseUrl}
          onChange={(e) => setCfg((c) => (c ? { ...c, searxngBaseUrl: e.target.value } : c))}
          className="mt-2 w-full rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2 text-sm"
        />
      </div>
    </div>
  );
}
