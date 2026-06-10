"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PullJobDTO } from "@/components/admin/AdminModelsPanel";
import { ConfirmModal } from "@/components/UiModal";
import { useShellUser } from "@/contexts/shell-user-context";
import { useUserSettingsContext } from "@/contexts/user-settings-context";
import { notifyDownloadReady } from "@/lib/notification-service";
import { normalizeLoginIdentifier } from "@/lib/login-identifier";
import { RECOMMENDED_OLLAMA_PULL_MODEL_NAME_SET } from "@/lib/recommended-ollama-models";
import { readResponseJson } from "@/lib/read-response-json";

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M18 6L6 18M6 6l12 12"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** All-rounder — nested squares (neutral, minimal) */
function IconCore({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="5" y="5" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <rect x="8.5" y="8.5" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** Fast — outline lightning */
function IconSwift({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M14 2.5L5.5 13.5H11l-1.5 8L18.5 10.5H13L14 2.5z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Capable / reasoning — simple text block */
function IconProse({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M6.5 4.5h11A1.5 1.5 0 0119 6v12a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 015 18V6A1.5 1.5 0 016.5 4.5z"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path d="M8 9.5h8M8 12.5h8M8 15.5h5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
}

function IconCustomModel({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="6" y="6" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 12h4M12 10v4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M5 12l4 4L19 6"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const ICON_WELL =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--sidebar-border)] bg-[var(--panel)] text-[var(--foreground)]";

const RECOMMENDED: readonly {
  name: string;
  title: string;
  description: string;
  badge: string;
  icon: typeof IconCore;
}[] = [
  {
    name: "gpt-oss:20b",
    title: "gpt-oss:20b",
    description: "Best all-rounder on this server — strong balance of quality and general capability.",
    badge: "Balanced",
    icon: IconCore,
  },
  {
    name: "gemma4:e4b",
    title: "gemma4:e4b",
    description: "Lightweight and fast — ideal for quick, efficient answers with lower resource use.",
    badge: "Fast and efficient",
    icon: IconSwift,
  },
  {
    name: "gemma4:26b",
    title: "gemma4:26b",
    description: "Highest capability — smarter reasoning, at the cost of speed and disk size.",
    badge: "Intelligent",
    icon: IconProse,
  },
];

function parseBig(s: string | null): bigint | null {
  if (s == null || s === "") return null;
  try {
    return BigInt(s);
  } catch {
    return null;
  }
}

function formatBytesShort(n: bigint): string {
  const v = Number(n);
  if (!Number.isFinite(v)) {
    const gb = Number(n) / 1e9;
    if (gb >= 1) return `${gb.toFixed(2)} GB`;
    const mb = Number(n) / 1e6;
    if (mb >= 1) return `${mb.toFixed(1)} MB`;
    return `${n} B`;
  }
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)} GB`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)} MB`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)} KB`;
  return `${Math.round(v)} B`;
}

function pullProgressPercent(job: PullJobDTO): number {
  const completed = parseBig(job.completedBytes);
  const total = parseBig(job.totalBytes);
  if (job.status === "pulling" && total !== null && completed !== null && total > BigInt(0)) {
    return Math.min(100, Math.max(0, Number((completed * BigInt(100)) / total)));
  }
  return Math.min(100, Math.max(0, job.progress));
}

/** Ollama often stays in "pulling" after the main byte counter hits 100% while tiny manifests/layers finish. */
function isPullFinishingPhase(
  job: PullJobDTO,
  pct: number,
  completed: bigint | null,
  total: bigint | null
): boolean {
  if (job.status !== "pulling") return false;
  if (total !== null && completed !== null && total > BigInt(0) && completed >= total) return true;
  if (pct >= 99.5) return true;
  return false;
}

/** Minimal in-card pull UI (not the admin PullJobCard). */
export function InlinePullProgress({
  title,
  job,
  onCancel,
  cancelling,
  showCancel = true,
}: {
  title: string;
  job: PullJobDTO;
  onCancel: () => void;
  cancelling: boolean;
  /** When false, hide the cancel control (e.g. another user’s download for non-admins). */
  showCancel?: boolean;
}) {
  const pct = pullProgressPercent(job);
  const completed = parseBig(job.completedBytes);
  const total = parseBig(job.totalBytes);
  const showBytes = total !== null && completed !== null;
  const statusLine = isPullFinishingPhase(job, pct, completed, total)
    ? "Finishing up…"
    : "Downloading";

  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-[var(--foreground)]">{title}</p>
          <p className="mt-0.5 text-xs text-[var(--muted)]">{statusLine}</p>
        </div>
        {showCancel ? (
          <button
            type="button"
            disabled={cancelling}
            onClick={onCancel}
            className="shrink-0 rounded-lg border border-[var(--sidebar-border)] px-3 py-1.5 text-xs font-semibold text-[var(--foreground)] transition hover:bg-[var(--surface-hover)] disabled:opacity-40"
          >
            {cancelling ? "…" : "Cancel"}
          </button>
        ) : null}
      </div>
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--inset)]">
        <div
          className="h-full rounded-full bg-[var(--foreground)] transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] tabular-nums text-[var(--muted)]">
        <span>{pct.toFixed(0)}%</span>
        {showBytes ? (
          <span className="truncate">
            {formatBytesShort(completed!)} / {formatBytesShort(total!)}
          </span>
        ) : null}
      </div>
    </div>
  );
}

type Tab = "recommended" | "custom";

export function GetModelsModal({
  open,
  onClose,
  onCatalogRefresh,
  installedModelNames = [],
  onModelDeleted,
}: {
  open: boolean;
  onClose: () => void;
  onCatalogRefresh?: () => void;
  /** Ollama model names currently on disk (from catalog). */
  installedModelNames?: readonly string[];
  /** e.g. clear chat model if it was removed */
  onModelDeleted?: (name: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("recommended");
  const [customName, setCustomName] = useState("");
  const [startingId, setStartingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeJobs, setActiveJobs] = useState<PullJobDTO[]>([]);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState<string | null>(null);
  const [deletingName, setDeletingName] = useState<string | null>(null);
  const prevActiveCount = useRef(0);
  const notifiedCompletedJobs = useRef(new Set<string>());

  const shellUser = useShellUser();
  const settingsCtx = useUserSettingsContext();
  const settingsRef = useRef(settingsCtx?.settings ?? null);
  settingsRef.current = settingsCtx?.settings ?? null;
  const isAdmin = Boolean(shellUser?.isAdmin);

  const canCancelPullJob = useCallback(
    (job: PullJobDTO) => {
      if (isAdmin) return true;
      return (
        normalizeLoginIdentifier(job.startedBy.email) ===
        normalizeLoginIdentifier(shellUser?.email ?? "")
      );
    },
    [isAdmin, shellUser?.email]
  );

  const installedSet = useMemo(() => new Set(installedModelNames), [installedModelNames]);

  const loadJobs = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/ollama/pull/jobs");
      const d = await readResponseJson<{
        active?: PullJobDTO[];
        recent?: PullJobDTO[];
      }>(r, {});
      if (!r.ok) return;
      setActiveJobs(d.active ?? []);
      for (const job of d.recent ?? []) {
        if (job.status !== "completed" || notifiedCompletedJobs.current.has(job.id)) continue;
        notifiedCompletedJobs.current.add(job.id);
        notifyDownloadReady(settingsRef.current, job.modelName);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    prevActiveCount.current = 0;
    notifiedCompletedJobs.current.clear();
    void loadJobs();
    const t = window.setInterval(() => void loadJobs(), 1500);
    return () => clearInterval(t);
  }, [open, loadJobs]);

  useEffect(() => {
    if (!open) return;
    const n = activeJobs.length;
    if (prevActiveCount.current > 0 && n === 0) {
      onCatalogRefresh?.();
    }
    prevActiveCount.current = n;
  }, [open, activeJobs.length, onCatalogRefresh]);

  useEffect(() => {
    if (!open) {
      setError(null);
      setStartingId(null);
      setTab("recommended");
      setDeleteConfirmName(null);
      return;
    }
    if (!isAdmin) {
      setTab("recommended");
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, isAdmin]);

  async function startPull(name: string, key: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    setStartingId(key);
    setError(null);
    try {
      const r = await fetch("/api/admin/ollama/pull/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const d = await readResponseJson<{
        job?: PullJobDTO;
        alreadyRunning?: boolean;
        error?: string;
      }>(r, {});
      if (!r.ok) {
        setError(d.error ?? `Could not start download (${r.status})`);
        return;
      }
      if (!d.job) {
        setError("Server returned no job. Try running: npx prisma migrate deploy");
        return;
      }
      void loadJobs();
      onCatalogRefresh?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Download failed");
    } finally {
      setStartingId(null);
    }
  }

  async function cancelJob(jobId: string) {
    setCancelId(jobId);
    try {
      const r = await fetch("/api/admin/ollama/pull/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      });
      const j = await readResponseJson<{ error?: string }>(r, {});
      if (!r.ok) setError(j.error ?? `Cancel failed (${r.status})`);
      void loadJobs();
    } finally {
      setCancelId(null);
    }
  }

  async function executeDelete(name: string) {
    if (!isAdmin) return;
    setDeletingName(name);
    setError(null);
    try {
      const r = await fetch("/api/ollama/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const j = await readResponseJson<{ error?: string; detail?: string }>(r, {});
      if (!r.ok) {
        const msg = j.error ?? j.detail ?? `Delete failed (${r.status})`;
        setError(msg);
        throw new Error(msg);
      }
      /** Clear picker selection before refreshing catalog so merge logic does not re-inject a stub row. */
      onModelDeleted?.(name);
      onCatalogRefresh?.();
    } finally {
      setDeletingName(null);
    }
  }

  if (!open || typeof document === "undefined") return null;

  const customTrimmed = customName.trim();
  const customInstalled = customTrimmed.length > 0 && installedSet.has(customTrimmed);
  const customPullJob = activeJobs.find(
    (j) => j.modelName === customTrimmed && j.status === "pulling"
  );
  const customPulling = Boolean(customPullJob);

  const otherPullJobs = activeJobs.filter(
    (j) =>
      j.status === "pulling" &&
      !RECOMMENDED_OLLAMA_PULL_MODEL_NAME_SET.has(j.modelName) &&
      !(tab === "custom" && customTrimmed !== "" && j.modelName === customTrimmed)
  );

  return (
    <>
      {createPortal(
    <div
      className="fixed inset-0 z-[var(--z-modal-high)] flex items-center justify-center bg-[var(--overlay)] p-4 backdrop-blur-[2px]"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal
        aria-labelledby="download-models-title"
        className="flex max-h-[min(760px,92vh)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--sidebar-border)] bg-[var(--modal-shell)] shadow-[0_24px_80px_-12px_rgba(0,0,0,0.55)] outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--sidebar-border)] bg-[var(--modal-shell)] px-5 py-4">
          <div>
            <h2 id="download-models-title" className="text-lg font-semibold text-[var(--foreground)]">
              Download models
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">Pull Ollama images to this server</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <CloseIcon />
          </button>
        </div>

        {isAdmin ? (
          <div className="flex shrink-0 gap-1.5 border-b border-[var(--sidebar-border)] px-3 pt-2">
            <button
              type="button"
              onClick={() => setTab("recommended")}
              className={`relative rounded-xl px-3.5 pb-3 pt-2 text-sm font-medium transition ${
                tab === "recommended"
                  ? "bg-[var(--surface-hover)] text-[var(--foreground)] shadow-sm"
                  : "text-[var(--muted)] hover:bg-[var(--surface)]/80 hover:text-[var(--foreground)]"
              }`}
            >
              Recommended
              {tab === "recommended" ? (
                <span className="absolute bottom-1 left-3 right-3 h-0.5 rounded-full bg-[var(--foreground)]/85" />
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => setTab("custom")}
              className={`relative rounded-xl px-3.5 pb-3 pt-2 text-sm font-medium transition ${
                tab === "custom"
                  ? "bg-[var(--surface-hover)] text-[var(--foreground)] shadow-sm"
                  : "text-[var(--muted)] hover:bg-[var(--surface)]/80 hover:text-[var(--foreground)]"
              }`}
            >
              Download Ollama model
              {tab === "custom" ? (
                <span className="absolute bottom-1 left-3 right-3 h-0.5 rounded-full bg-[var(--foreground)]/85" />
              ) : null}
            </button>
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--background)]/20 px-4 py-4 sm:px-5">
          {isAdmin && tab === "custom" ? (
            customPullJob ? (
            <div className="rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)]/90 p-4 shadow-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                <div className={ICON_WELL} aria-hidden>
                  <IconCustomModel className="h-4 w-4 opacity-90" />
                </div>
                <InlinePullProgress
                  title={customTrimmed}
                  job={customPullJob}
                  onCancel={() => void cancelJob(customPullJob.id)}
                  cancelling={cancelId === customPullJob.id}
                  showCancel={canCancelPullJob(customPullJob)}
                />
              </div>
            </div>
          ) : startingId === "custom" && customTrimmed ? (
            <div className="rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)]/90 p-4 shadow-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className={ICON_WELL} aria-hidden>
                  <IconCustomModel className="h-4 w-4 opacity-90" />
                </div>
                <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                  <span className="truncate font-mono text-sm font-semibold text-[var(--foreground)]">
                    {customTrimmed}
                  </span>
                  <span className="shrink-0 text-xs text-[var(--muted)]">Starting…</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)]/90 p-4 shadow-sm">
              <div className="flex gap-3">
                <div className={ICON_WELL} aria-hidden>
                  <IconCustomModel className="h-4 w-4 opacity-90" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[var(--foreground)]">Specific model from Ollama</p>
                  <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">
                    Browse models on{" "}
                    <a
                      href="https://ollama.com/search"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-[var(--foreground)] underline decoration-[var(--sidebar-border)] underline-offset-2 transition hover:decoration-[var(--foreground)]"
                    >
                      ollama.com/search
                    </a>
                    , then paste the pull name below exactly as Ollama shows it. Example:{" "}
                    <code className="rounded bg-[var(--panel)] px-1.5 py-0.5 font-mono text-xs text-[var(--foreground)]">
                      llama3.2:3b
                    </code>
                    .
                  </p>
                </div>
              </div>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    if (customInstalled || customPulling || startingId !== null) return;
                    void startPull(customName, "custom");
                  }}
                  placeholder="model:tag"
                  className="min-w-0 flex-1 rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-4 py-3 text-sm text-[var(--foreground)] outline-none transition focus:border-[var(--focus-ring)] focus:ring-2 focus:ring-[var(--focus-ring)]/30"
                />
                {customInstalled ? (
                  <div className="flex w-[7.25rem] shrink-0 flex-col gap-1.5 sm:self-center">
                    <button
                      type="button"
                      disabled
                      aria-label={`${customTrimmed} is installed`}
                      className="inline-flex w-full cursor-default items-center justify-center gap-1.5 rounded-lg border border-[var(--sidebar-border)] bg-[var(--panel)] px-2.5 py-2 text-xs font-semibold text-[var(--foreground)] opacity-95"
                    >
                      <CheckIcon className="h-3.5 w-3.5 shrink-0" />
                      Installed
                    </button>
                    <button
                      type="button"
                      disabled={deletingName !== null}
                      onClick={() => setDeleteConfirmName(customTrimmed)}
                      className="w-full rounded-lg border border-[var(--destructive)]/35 px-2.5 py-2 text-xs font-semibold text-[var(--error-fg)] transition hover:bg-[var(--destructive-bg)] disabled:opacity-40"
                    >
                      {deletingName === customTrimmed ? "…" : "Delete"}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={startingId !== null || !customTrimmed}
                    onClick={() => void startPull(customName, "custom")}
                    className="shrink-0 rounded-xl border border-[var(--foreground)]/15 bg-[var(--foreground)] px-6 py-3 text-sm font-semibold text-[var(--background)] shadow-sm transition hover:brightness-110 active:scale-[0.98] disabled:opacity-45"
                  >
                    Download
                  </button>
                )}
              </div>
            </div>
          )
          ) : (
            <ul className="space-y-3.5">
              {RECOMMENDED.map((rec) => {
                const Icon = rec.icon;
                const pullJob = activeJobs.find(
                  (j) => j.modelName === rec.name && j.status === "pulling"
                );
                const startingThis = startingId === rec.name && !pullJob;
                return (
                  <li key={rec.name}>
                    <div className="group rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)]/90 p-3.5 shadow-sm transition hover:border-[var(--foreground)]/12">
                      {pullJob ? (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                          <div className={ICON_WELL} aria-hidden>
                            <Icon className="h-4 w-4 opacity-90" />
                          </div>
                          <InlinePullProgress
                            title={rec.title}
                            job={pullJob}
                            onCancel={() => void cancelJob(pullJob.id)}
                            cancelling={cancelId === pullJob.id}
                            showCancel={canCancelPullJob(pullJob)}
                          />
                        </div>
                      ) : startingThis ? (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                          <div className={ICON_WELL} aria-hidden>
                            <Icon className="h-4 w-4 opacity-90" />
                          </div>
                          <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                            <span className="font-semibold text-[var(--foreground)]">
                              {rec.title}
                            </span>
                            <span className="shrink-0 text-xs text-[var(--muted)]">Starting…</span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                          <div className={ICON_WELL} aria-hidden>
                            <Icon className="h-4 w-4 opacity-90" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[var(--foreground)]">
                                {rec.title}
                              </span>
                              <span
                                className="rounded-md border border-[var(--sidebar-border)] bg-[var(--panel)] px-2 py-0.5 text-[10px] font-semibold uppercaser text-[var(--muted)]"
                                title={rec.badge}
                              >
                                {rec.badge}
                              </span>
                            </div>
                            <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{rec.description}</p>
                          </div>
                          <div className="flex shrink-0 flex-col gap-1.5 sm:self-center">
                            {installedSet.has(rec.name) ? (
                              isAdmin ? (
                                <div className="flex w-[7.25rem] flex-col gap-1.5">
                                  <button
                                    type="button"
                                    disabled
                                    aria-label={`${rec.title} is installed`}
                                    className="inline-flex w-full cursor-default items-center justify-center gap-1.5 rounded-lg border border-[var(--sidebar-border)] bg-[var(--panel)] px-2.5 py-2 text-xs font-semibold text-[var(--foreground)] opacity-95"
                                  >
                                    <CheckIcon className="h-3.5 w-3.5 shrink-0" />
                                    Installed
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingName !== null}
                                    onClick={() => setDeleteConfirmName(rec.name)}
                                    className="w-full rounded-lg border border-[var(--destructive)]/35 px-2.5 py-2 text-xs font-semibold text-[var(--error-fg)] transition hover:bg-[var(--destructive-bg)] disabled:opacity-40"
                                  >
                                    {deletingName === rec.name ? "…" : "Delete"}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled
                                  aria-label={`${rec.title} is installed`}
                                  className="inline-flex w-full min-w-[7.25rem] cursor-default items-center justify-center gap-1.5 rounded-lg border border-[var(--sidebar-border)] bg-[var(--panel)] px-3 py-2.5 text-xs font-semibold text-[var(--foreground)] opacity-95 sm:w-auto"
                                >
                                  <CheckIcon className="h-3.5 w-3.5 shrink-0" />
                                  Installed
                                </button>
                              )
                            ) : (
                              <button
                                type="button"
                                disabled={startingId !== null}
                                onClick={() => void startPull(rec.name, rec.name)}
                                className="shrink-0 rounded-xl border border-[var(--foreground)]/15 bg-[var(--foreground)] px-5 py-2.5 text-sm font-semibold text-[var(--background)] shadow-sm transition hover:brightness-110 active:scale-[0.98] disabled:opacity-45 sm:self-center"
                              >
                                Download
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {error ? (
            <p className="mt-4 text-sm text-[var(--error-fg)]">{error}</p>
          ) : null}

          {isAdmin && otherPullJobs.length > 0 ? (
            <div className="mt-6 space-y-2">
              <h3 className="text-xs font-bold uppercase text-[var(--muted)]">
                Also downloading
              </h3>
              {otherPullJobs.map((job) => (
                <div
                  key={job.id}
                  className="rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)]/90 p-3.5 shadow-sm"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                    <div className={ICON_WELL} aria-hidden>
                      <IconCustomModel className="h-4 w-4 opacity-90" />
                    </div>
                    <InlinePullProgress
                      title={job.modelName}
                      job={job}
                      onCancel={() => void cancelJob(job.id)}
                      cancelling={cancelId === job.id}
                      showCancel={canCancelPullJob(job)}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {isAdmin && tab === "custom" ? (
            <p className="mt-4 border-t border-[var(--sidebar-border)] pt-3 text-center text-[11px] leading-snug text-[var(--muted)]">
              Pulls use disk; running needs RAM and GPU memory if you use one. Choose a size this server can run. If you
              do not know what these tags mean or what this server can handle, do not use this tab—use Recommended
              instead.
            </p>
          ) : null}

        </div>
      </div>
    </div>,
        document.body
      )}
      <ConfirmModal
        open={isAdmin && !!deleteConfirmName}
        title="Delete model"
        message={
          deleteConfirmName
            ? `Delete model "${deleteConfirmName}" from Ollama? This removes it from disk.`
            : ""
        }
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteConfirmName(null)}
        onConfirm={async () => {
          if (deleteConfirmName) await executeDelete(deleteConfirmName);
        }}
      />
    </>
  );
}
