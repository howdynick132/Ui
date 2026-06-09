"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { AdminSettingsSaveResult, RegisterAdminSettingsSave } from "./admin-settings-save-types";

type AppCfg = {
  globalSystemPrompt: string;
  defaultTheme: string | null;
  repetitionLoopProtectionEnabled: boolean;
};

export function AdminGeneralSettings({
  registerSave,
}: {
  registerSave?: RegisterAdminSettingsSave;
}) {
  const router = useRouter();
  const [cfg, setCfg] = useState<AppCfg | null>(null);
  const [globalSystemPrompt, setGlobalSystemPrompt] = useState("");
  const [repetitionLoopProtectionEnabled, setRepetitionLoopProtectionEnabled] = useState(true);

  const load = useCallback(async () => {
    const r = await fetch("/api/admin/app-config");
    if (!r.ok) return;
    const d = (await r.json()) as AppCfg;
    setCfg(d);
    setGlobalSystemPrompt(d.globalSystemPrompt ?? "");
    setRepetitionLoopProtectionEnabled(d.repetitionLoopProtectionEnabled !== false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async (): Promise<AdminSettingsSaveResult> => {
    try {
      const r = await fetch("/api/admin/app-config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ globalSystemPrompt, repetitionLoopProtectionEnabled }),
      });
      const j = (await r.json()) as AppCfg & { error?: string };
      if (!r.ok) {
        return { ok: false, error: j.error ?? "Save failed" };
      }
      setCfg(j);
      setRepetitionLoopProtectionEnabled(j.repetitionLoopProtectionEnabled !== false);
      router.refresh();
      return { ok: true };
    } catch {
      return { ok: false, error: "Network error" };
    }
  }, [globalSystemPrompt, repetitionLoopProtectionEnabled, router]);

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

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <label className="text-sm font-semibold text-[var(--foreground)]">
          Repetition loop protection
        </label>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Stops streaming automatically when the model looks stuck repeating the same text, so
          runaway generations don&apos;t burn compute.
        </p>
        <div className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-4 py-3">
          <span className="text-sm text-[var(--foreground)]">
            {repetitionLoopProtectionEnabled ? "On" : "Off"}
          </span>
          <button
            id="repetition-loop-protection"
            type="button"
            role="switch"
            aria-checked={repetitionLoopProtectionEnabled}
            aria-label={
              repetitionLoopProtectionEnabled
                ? "Turn off repetition loop protection"
                : "Turn on repetition loop protection"
            }
            onClick={() => setRepetitionLoopProtectionEnabled((v) => !v)}
            className={`settings-switch ${
              repetitionLoopProtectionEnabled
                ? "bg-[var(--foreground)]"
                : "bg-[var(--popover)] shadow-[inset_0_0_0_1px_var(--sidebar-border)]"
            }`}
          >
            <span
              className={`settings-switch-thumb ${
                repetitionLoopProtectionEnabled
                  ? "translate-x-5 bg-[var(--background)] ring-1 ring-[var(--sidebar-border)]/40"
                  : "translate-x-0 bg-[var(--surface)] ring-1 ring-[var(--sidebar-border)]"
              }`}
              aria-hidden
            />
          </button>
        </div>
      </div>

      <div>
        <label className="text-sm font-semibold text-[var(--foreground)]">System Prompt</label>
        <p className="mt-1 text-sm text-[var(--muted)]">
          This system prompt is applied to <strong>every user&apos;s</strong> chats on top of their own.
          {" "}
          To set your personal system prompt, open <strong>Settings</strong> and go to{" "}
          <strong>Personalization</strong>.
        </p>
        <textarea
          value={globalSystemPrompt}
          onChange={(e) => setGlobalSystemPrompt(e.target.value)}
          rows={10}
          placeholder="Enter global system prompt here"
          className="mt-3 w-full resize-y rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-3 text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
        />
      </div>
    </div>
  );
}
