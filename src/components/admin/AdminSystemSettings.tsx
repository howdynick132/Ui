"use client";

import { useCallback, useEffect, useState } from "react";
import { normalizeAutoRebootClockHour } from "@/lib/auto-reboot-schedule";
import { ConfirmModal } from "@/components/UiModal";
import type { AdminSettingsSaveResult, RegisterAdminSettingsSave } from "./admin-settings-save-types";

type AutoReboot = {
  autoRebootEnabled: boolean;
  autoRebootHours: number;
  autoRebootMinute: number;
};

type SystemCfg = {
  autoModelContextEnabled: boolean;
  manualModelNumCtx: number;
  maxConcurrentChatStreams: number;
  ollamaModelKeepAliveMinutes: number;
};

export function AdminSystemSettings({
  registerSave,
}: {
  registerSave?: RegisterAdminSettingsSave;
}) {
  const [cfg, setCfg] = useState<SystemCfg | null>(null);
  const [auto, setAuto] = useState<AutoReboot>({
    autoRebootEnabled: false,
    autoRebootHours: 3,
    autoRebootMinute: 0,
  });
  const [loading, setLoading] = useState(true);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r1, r2] = await Promise.all([
        fetch("/api/admin/app-config"),
        fetch("/api/admin/system/auto-reboot"),
      ]);
      if (r1.ok) {
        const d = (await r1.json()) as SystemCfg;
        setCfg({
          autoModelContextEnabled: d.autoModelContextEnabled !== false,
          manualModelNumCtx: d.manualModelNumCtx ?? 8192,
          maxConcurrentChatStreams: d.maxConcurrentChatStreams ?? 4,
          ollamaModelKeepAliveMinutes: d.ollamaModelKeepAliveMinutes ?? 5,
        });
      }
      if (r2.ok) {
        const a = (await r2.json()) as AutoReboot;
        const m = a.autoRebootMinute;
        setAuto({
          autoRebootEnabled: a.autoRebootEnabled,
          autoRebootHours: normalizeAutoRebootClockHour(a.autoRebootHours),
          autoRebootMinute: m >= 0 && m <= 59 ? m : 0,
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async (): Promise<AdminSettingsSaveResult> => {
    if (!cfg) return { ok: false, error: "Not loaded" };
    try {
      const r1 = await fetch("/api/admin/app-config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          autoModelContextEnabled: cfg.autoModelContextEnabled,
          manualModelNumCtx: cfg.manualModelNumCtx,
          maxConcurrentChatStreams: cfg.maxConcurrentChatStreams,
          ollamaModelKeepAliveMinutes: cfg.ollamaModelKeepAliveMinutes,
        }),
      });
      const j1 = (await r1.json()) as SystemCfg & {
        error?: string;
        ollamaConcurrency?: { applied: boolean; parallel: number; local: boolean; error?: string };
      };
      if (!r1.ok) {
        return { ok: false, error: j1.error ?? "Save failed" };
      }
      setCfg({
        autoModelContextEnabled: j1.autoModelContextEnabled !== false,
        manualModelNumCtx: j1.manualModelNumCtx ?? 8192,
        maxConcurrentChatStreams: j1.maxConcurrentChatStreams ?? 4,
        ollamaModelKeepAliveMinutes: j1.ollamaModelKeepAliveMinutes ?? 5,
      });
      if (j1.ollamaConcurrency?.local && !j1.ollamaConcurrency.applied && j1.ollamaConcurrency.error) {
        return {
          ok: false,
          error: `Saved app limit, but Ollama was not updated: ${j1.ollamaConcurrency.error}`,
        };
      }

      const r2 = await fetch("/api/admin/system/auto-reboot", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(auto),
      });
      const d2 = (await r2.json()) as AutoReboot & { error?: string };
      if (!r2.ok) {
        return { ok: false, error: d2.error ?? "Could not save auto-reboot settings" };
      }
      setAuto({
        autoRebootEnabled: d2.autoRebootEnabled,
        autoRebootHours: d2.autoRebootHours,
        autoRebootMinute: d2.autoRebootMinute,
      });
      return { ok: true };
    } catch {
      return { ok: false, error: "Network error" };
    }
  }, [cfg, auto]);

  useEffect(() => {
    if (!registerSave) return;
    if (loading || !cfg) {
      registerSave(null);
      return;
    }
    registerSave({ save });
    return () => registerSave(null);
  }, [registerSave, loading, cfg, save]);

  async function deleteCalibrations() {
    setDeleteError(null);
    setDeleteMessage(null);
    const r = await fetch("/api/admin/model-calibrations", { method: "DELETE" });
    const d = (await r.json().catch(() => ({}))) as { error?: string; deleted?: number };
    if (!r.ok) {
      setDeleteError(d.error ?? "Delete failed");
      return;
    }
    setDeleteMessage(
      `Deleted ${d.deleted ?? 0} saved calibration profile(s). Models will recalibrate on their next UI-driven run.`
    );
  }

  if (loading || !cfg) {
    return <p className="text-sm text-[var(--muted)]">Loading…</p>;
  }

  const autoCtx = cfg.autoModelContextEnabled;

  return (
    <div className="mx-auto max-w-2xl space-y-10 pb-4">
      <section>
        <h2 className="text-base font-semibold text-[var(--foreground)]">Model context</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          On first UI-driven use of a model, the app measures memory at a small context window and
          estimates a safe context size within fixed VRAM and RAM budgets. Profiles are stored per
          model and Ollama base URL.
        </p>

        <div className="mt-4 flex items-center justify-between gap-4 rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-4 py-3">
          <div>
            <div className="text-sm font-medium text-[var(--foreground)]">Automatically decide model context</div>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              When off, calibration still runs on first start but launches use the manual value below.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoCtx}
            aria-label={
              autoCtx ? "Turn off automatic model context" : "Turn on automatic model context"
            }
            onClick={() =>
              setCfg((c) => (c ? { ...c, autoModelContextEnabled: !c.autoModelContextEnabled } : c))
            }
            className={`settings-switch ${
              autoCtx
                ? "bg-[var(--foreground)]"
                : "bg-[var(--popover)] shadow-[inset_0_0_0_1px_var(--sidebar-border)]"
            }`}
          >
            <span
              className={`settings-switch-thumb ${
                autoCtx
                  ? "translate-x-5 bg-[var(--background)] ring-1 ring-[var(--sidebar-border)]/40"
                  : "translate-x-0 bg-[var(--surface)] ring-1 ring-[var(--sidebar-border)]"
              }`}
              aria-hidden
            />
          </button>
        </div>

        {!autoCtx ? (
          <div
            className="mt-4 rounded-xl border border-[var(--warning-fg)]/35 bg-[var(--destructive-bg)] px-4 py-3 text-sm text-[var(--foreground)]"
            role="alert"
          >
            <strong className="font-semibold">Warning:</strong> Manual context can overload GPU or system
            memory, cause crashes, or make Ollama slow if set too high. Prefer automatic mode unless you
            know your hardware limits.
          </div>
        ) : null}

        {!autoCtx ? (
          <div className="mt-4">
            <label className="text-sm font-medium text-[var(--foreground)]" htmlFor="manual-ctx">
              Manual context length
            </label>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Applied to UI-launched Ollama requests when automatic mode is off (512–128,000).
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <input
                id="manual-ctx"
                type="range"
                min={512}
                max={128_000}
                step={256}
                value={cfg.manualModelNumCtx}
                onChange={(e) =>
                  setCfg((c) =>
                    c ? { ...c, manualModelNumCtx: Number(e.target.value) } : c
                  )
                }
                className="min-w-[200px] flex-1 accent-[var(--foreground)]"
              />
              <span className="tabular-nums text-sm font-medium text-[var(--foreground)]">
                {cfg.manualModelNumCtx.toLocaleString()}
              </span>
            </div>
          </div>
        ) : null}

        <div className="mt-6">
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="rounded-xl border border-red-500/50 bg-red-500/10 px-4 py-2.5 text-sm font-medium text-red-200 hover:bg-red-500/20"
          >
            Delete all model calibrations
          </button>
          <p className="mt-2 text-xs text-[var(--muted)]">
            Removes stored per-model profiles so the next UI-driven run will measure again.
          </p>
          {deleteError ? <p className="mt-2 text-sm text-[var(--error-fg)]">{deleteError}</p> : null}
          {deleteMessage ? (
            <p className="mt-2 text-sm text-[var(--muted)]" role="status">
              {deleteMessage}
            </p>
          ) : null}
        </div>
      </section>

      <section>
        <h2 className="text-base font-semibold text-[var(--foreground)]">Concurrency</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Maximum number of chats that can stream at once (1–8). On local Ollama, saving also sets{" "}
          <code className="rounded bg-[var(--surface)] px-1 text-xs">OLLAMA_NUM_PARALLEL</code> and
          restarts the service so the backend matches this limit.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <input
            type="range"
            min={1}
            max={8}
            step={1}
            value={cfg.maxConcurrentChatStreams}
            onChange={(e) =>
              setCfg((c) =>
                c ? { ...c, maxConcurrentChatStreams: Number(e.target.value) } : c
              )
            }
            className="min-w-[200px] flex-1 accent-[var(--foreground)]"
          />
          <span className="tabular-nums text-sm font-medium text-[var(--foreground)]">
            {cfg.maxConcurrentChatStreams}
          </span>
        </div>
      </section>

      <section>
        <h2 className="text-base font-semibold text-[var(--foreground)]">Ollama model memory</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          After UI-driven requests, Ollama keeps the model loaded for this duration before unloading
          idle weights from memory (5–60 minutes). Applies to chat streaming, web search, deep research,
          titles, smart search, and calibration probes.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <label className="text-sm font-medium text-[var(--foreground)]" htmlFor="keep-alive-min">
            Keep loaded
          </label>
          <input
            id="keep-alive-min"
            type="range"
            min={5}
            max={60}
            step={1}
            value={cfg.ollamaModelKeepAliveMinutes}
            onChange={(e) =>
              setCfg((c) =>
                c ? { ...c, ollamaModelKeepAliveMinutes: Number(e.target.value) } : c
              )
            }
            className="min-w-[200px] flex-1 accent-[var(--foreground)]"
          />
          <span className="tabular-nums text-sm font-medium text-[var(--foreground)]">
            {cfg.ollamaModelKeepAliveMinutes} min
          </span>
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-[var(--foreground)]">Daily scheduled reboot</h2>
          <button
            type="button"
            role="switch"
            aria-checked={auto.autoRebootEnabled}
            aria-label={
              auto.autoRebootEnabled ? "Turn off daily scheduled reboot" : "Turn on daily scheduled reboot"
            }
            onClick={() =>
              setAuto((a) => ({ ...a, autoRebootEnabled: !a.autoRebootEnabled }))
            }
            className={`settings-switch ${
              auto.autoRebootEnabled
                ? "bg-[var(--foreground)]"
                : "bg-[var(--popover)] shadow-[inset_0_0_0_1px_var(--sidebar-border)]"
            }`}
          >
            <span
              className={`settings-switch-thumb ${
                auto.autoRebootEnabled
                  ? "translate-x-5 bg-[var(--background)] ring-1 ring-[var(--sidebar-border)]/40"
                  : "translate-x-0 bg-[var(--surface)] ring-1 ring-[var(--sidebar-border)]"
              }`}
              aria-hidden
            />
          </button>
        </div>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Once daily at server local time below. Requires shutdown permission on the host.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2 sm:gap-3">
          <span className="text-sm font-medium text-[var(--foreground)]">Time</span>
          <select
            id="reboot-hour"
            aria-label="Hour (24h)"
            value={auto.autoRebootHours}
            onChange={(e) =>
              setAuto((a) => ({ ...a, autoRebootHours: Number(e.target.value) }))
            }
            className="min-h-[44px] min-w-[4.5rem] rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2 text-sm tabular-nums text-[var(--foreground)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}
              </option>
            ))}
          </select>
          <span className="text-sm text-[var(--muted)]" aria-hidden>
            :
          </span>
          <select
            id="reboot-minute"
            aria-label="Minute"
            value={auto.autoRebootMinute}
            onChange={(e) =>
              setAuto((a) => ({ ...a, autoRebootMinute: Number(e.target.value) }))
            }
            className="min-h-[44px] min-w-[4.5rem] rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2 text-sm tabular-nums text-[var(--foreground)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            {Array.from({ length: 60 }, (_, m) => (
              <option key={m} value={m}>
                {String(m).padStart(2, "0")}
              </option>
            ))}
          </select>
        </div>
      </section>

      <ConfirmModal
        open={deleteOpen}
        title="Delete all model calibrations?"
        message="This removes every stored per-model memory profile. The next time each model is used from the app, calibration will run again before the normal reply."
        confirmLabel="Delete all"
        cancelLabel="Cancel"
        danger
        onConfirm={deleteCalibrations}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}
