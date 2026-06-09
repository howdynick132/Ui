"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmModal } from "@/components/UiModal";

type Row = { name: string; parameterSize?: string };

export type PullJobDTO = {
  id: string;
  modelName: string;
  status: string;
  progress: number;
  completedBytes: string | null;
  totalBytes: string | null;
  error: string | null;
  lastLine: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  startedBy: { email: string; displayName: string | null };
};

/** Avoid `response.json()` on empty/HTML bodies (throws "Unexpected end of JSON input"). */
async function readResponseJson<T extends Record<string, unknown>>(r: Response, fallback: T): Promise<T> {
  const text = await r.text();
  if (!text.trim()) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function parseBig(s: string | null): bigint | null {
  if (s == null || s === "") return null;
  try {
    return BigInt(s);
  } catch {
    return null;
  }
}

function formatBytes(n: bigint): string {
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

function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "…";
  if (seconds > 3600 * 24) return "1d+";
  if (seconds >= 3600) return `${Math.ceil(seconds / 3600)}h ${Math.ceil((seconds % 3600) / 60)}m`;
  if (seconds >= 60) return `${Math.ceil(seconds / 60)}m ${Math.ceil(seconds % 60)}s`;
  return `${Math.max(1, Math.ceil(seconds))}s`;
}

export function PullJobCard({
  job,
  samplesRef,
  onCancel,
  cancelling,
}: {
  job: PullJobDTO;
  samplesRef: React.MutableRefObject<Map<string, { t: number; b: bigint }[]>>;
  onCancel: (id: string) => void;
  cancelling: boolean;
}) {
  const pulling = job.status === "pulling";
  const completed = parseBig(job.completedBytes);
  const total = parseBig(job.totalBytes);

  useEffect(() => {
    if (!pulling || completed === null) return;
    const t = Date.now();
    const arr = samplesRef.current.get(job.id) ?? [];
    const next = [...arr, { t, b: completed }].slice(-8);
    samplesRef.current.set(job.id, next);
  }, [job.id, job.completedBytes, job.updatedAt, pulling, completed, samplesRef]);

  let etaText = "Estimating…";
  if (pulling && total !== null && completed !== null && total > BigInt(0)) {
    const remain = total - completed;
    if (remain <= BigInt(0)) etaText = "Finishing…";
    else {
      const hist = samplesRef.current.get(job.id) ?? [];
      if (hist.length >= 2) {
        const a = hist[hist.length - 2]!;
        const b = hist[hist.length - 1]!;
        const dt = (b.t - a.t) / 1000;
        const db = b.b - a.b;
        if (dt > 0.2 && db > BigInt(0)) {
          const rate = Number(db) / dt;
          if (rate > 0) {
            etaText = `~${formatEta(Number(remain) / rate)} left`;
          }
        }
      }
    }
  } else if (pulling && total === null) {
    etaText = "Size unknown — wait for manifest";
  }

  const pct =
    pulling && total !== null && completed !== null && total > BigInt(0)
      ? Math.min(100, Math.max(0, Number((completed * BigInt(100)) / total)))
      : Math.min(100, Math.max(0, job.progress));

  const finishingUp =
    pulling &&
    ((total !== null && completed !== null && total > BigInt(0) && completed >= total) || pct >= 99.5);

  const statusLabel =
    job.status === "completed"
      ? "Done"
      : job.status === "failed"
        ? "Failed"
        : job.status === "cancelled"
          ? "Cancelled"
          : finishingUp
            ? "Finishing up…"
            : "Downloading";

  const statusClass =
    job.status === "completed"
      ? "bg-[var(--success)]/15 text-[var(--success)]"
      : job.status === "failed"
        ? "bg-[var(--destructive-bg)] text-[var(--error-fg)]"
        : job.status === "cancelled"
          ? "bg-[var(--muted)]/20 text-[var(--muted)]"
          : "border border-[var(--foreground)]/25 bg-[var(--foreground)]/10 text-[var(--foreground)]";

  const starter =
    job.startedBy.displayName?.trim() || job.startedBy.email;

  return (
    <div className="rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate font-semibold text-[var(--foreground)]">{job.modelName}</h3>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${statusClass}`}>
              {statusLabel}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Started by <span className="font-medium text-[var(--foreground)]/90">{starter}</span>
            <span className="mx-1">·</span>
            {new Date(job.createdAt).toLocaleString()}
          </p>
          {job.lastLine ? (
            <p className="mt-2 line-clamp-2 font-mono text-[11px] text-[var(--muted)]">{job.lastLine}</p>
          ) : null}
          {job.error ? (
            <p className="mt-2 text-xs text-[var(--error-fg)]">{job.error}</p>
          ) : null}
        </div>
        {pulling ? (
          <button
            type="button"
            disabled={cancelling}
            onClick={() => onCancel(job.id)}
            className="shrink-0 rounded-full border border-[var(--destructive)]/40 bg-[var(--destructive-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--error-fg)] transition hover:bg-[var(--destructive-bg)]"
          >
            {cancelling ? "…" : "Cancel"}
          </button>
        ) : null}
      </div>

      {pulling ? (
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
            <span>{etaText}</span>
            {total !== null && completed !== null ? (
              <span className="font-mono tabular-nums">
                {formatBytes(completed)} / {formatBytes(total)}
              </span>
            ) : (
              <span className="tabular-nums">{pct.toFixed(0)}%</span>
            )}
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--inset)] ring-1 ring-[var(--sidebar-border)]">
            <div
              className="h-full rounded-full bg-[var(--foreground)] transition-all duration-500 ease-out"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AdminModelsPanel() {
  const [models, setModels] = useState<Row[]>([]);
  const [loadedNames, setLoadedNames] = useState<string[]>([]);
  const [baseUrl, setBaseUrl] = useState("");
  const [query, setQuery] = useState("");
  const [pullName, setPullName] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeJobs, setActiveJobs] = useState<PullJobDTO[]>([]);
  const [recentJobs, setRecentJobs] = useState<PullJobDTO[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [selectorHidden, setSelectorHidden] = useState<Set<string>>(() => new Set());
  const [selectorSaving, setSelectorSaving] = useState<string | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState<string | null>(null);
  const samplesRef = useRef<Map<string, { t: number; b: bigint }[]>>(new Map());

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/ollama/models");
      const d = await readResponseJson<{
        models?: Row[];
        loadedNames?: string[];
        baseUrl?: string;
        modelSelectorHiddenNames?: string[];
        error?: string;
      }>(r, {});
      if (!r.ok) {
        setError(d.error ?? `Failed to load models (${r.status})`);
        return;
      }
      setModels(d.models ?? []);
      setLoadedNames(d.loadedNames ?? []);
      setBaseUrl(d.baseUrl ?? "");
      setSelectorHidden(new Set(d.modelSelectorHiddenNames ?? []));
      setError(null);
    } catch {
      setError("Network error");
    }
  }, []);

  const loadJobs = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/ollama/pull/jobs");
      const d = await readResponseJson<{
        active?: PullJobDTO[];
        recent?: PullJobDTO[];
        error?: string;
      }>(r, {});
      if (!r.ok) return;
      setActiveJobs(d.active ?? []);
      setRecentJobs(d.recent ?? []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadJobs();
    const t = window.setInterval(() => void loadJobs(), 1500);
    return () => clearInterval(t);
  }, [loadJobs]);

  useEffect(() => {
    const ids = new Set(activeJobs.map((j) => j.id));
    for (const key of samplesRef.current.keys()) {
      if (!ids.has(key)) samplesRef.current.delete(key);
    }
  }, [activeJobs]);

  useEffect(() => {
    const done = activeJobs.length === 0;
    if (done) void load();
  }, [activeJobs.length, load]);

  const filtered = models.filter((m) => m.name.toLowerCase().includes(query.trim().toLowerCase()));

  async function setModelInSelector(modelName: string, visible: boolean) {
    setSelectorSaving(modelName);
    setError(null);
    const next = new Set(selectorHidden);
    if (visible) next.delete(modelName);
    else next.add(modelName);
    try {
      const r = await fetch("/api/admin/app-config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelSelectorHiddenNames: [...next].sort() }),
      });
      const j = await readResponseJson<{
        modelSelectorHiddenNames?: string[];
        error?: string;
        detail?: string;
      }>(r, {});
      if (!r.ok) {
        const parts = [j.error, j.detail].filter((x): x is string => typeof x === "string" && x.length > 0);
        setError(parts.join(" — ") || `Could not update model selector (${r.status})`);
        return;
      }
      setSelectorHidden(new Set(j.modelSelectorHiddenNames ?? [...next]));
    } catch {
      setError("Network error");
    } finally {
      setSelectorSaving(null);
    }
  }

  async function startPull() {
    const name = pullName.trim();
    if (!name) return;
    setStarting(true);
    setError(null);
    try {
      const r = await fetch("/api/admin/ollama/pull/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const d = await readResponseJson<{
        job?: PullJobDTO;
        alreadyRunning?: boolean;
        error?: string;
      }>(r, {});
      if (!r.ok) {
        setError(
          d.error ??
            (r.status === 404
              ? "Download API not found. Redeploy or restart the app so /api/admin/ollama/pull/start exists."
              : `Could not start download (${r.status})`)
        );
        return;
      }
      if (!d.job) {
        setError(
          "Server returned no job. If you just upgraded, run database migrations: npx prisma migrate deploy"
        );
        return;
      }
      setPullName("");
      void loadJobs();
      if (!d.alreadyRunning) void load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start download");
    } finally {
      setStarting(false);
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
      if (!r.ok) {
        setError(j.error ?? `Cancel failed (${r.status})`);
      }
      void loadJobs();
    } finally {
      setCancelId(null);
    }
  }

  async function executeDelete(name: string) {
    const r = await fetch("/api/admin/ollama/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!r.ok) {
      const j = await readResponseJson<{ error?: string }>(r, {});
      setError(j.error ?? `Delete failed (${r.status})`);
      return;
    }
    void load();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-[var(--foreground)]">Models</h2>
          <p className="text-xs text-[var(--muted)]">{baseUrl}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            value={pullName}
            onChange={(e) => setPullName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void startPull();
            }}
            placeholder="model:tag"
            className="min-w-[160px] flex-1 rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-4 py-2.5 text-sm text-[var(--foreground)] outline-none transition focus:ring-2 focus:ring-[var(--focus-ring)]"
          />
          <button
            type="button"
            disabled={starting || !pullName.trim()}
            onClick={() => void startPull()}
            className="rounded-full border border-[var(--foreground)]/20 bg-[var(--foreground)] px-5 py-2.5 text-sm font-semibold text-[var(--background)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {starting ? "Queueing…" : "Download"}
          </button>
        </div>
      </div>

      {activeJobs.length > 0 ? (
        <section className="space-y-3">
          <h3 className="text-xs font-bold uppercase text-[var(--muted)]">Active downloads</h3>
          <div className="space-y-3">
            {activeJobs.map((job) => (
              <PullJobCard
                key={job.id}
                job={job}
                samplesRef={samplesRef}
                onCancel={cancelJob}
                cancelling={cancelId === job.id}
              />
            ))}
          </div>
        </section>
      ) : null}

      {recentJobs.length > 0 ? (
        <section className="space-y-2">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="flex w-full items-center justify-between rounded-xl border border-dashed border-[var(--sidebar-border)] bg-[var(--surface)]/50 px-4 py-2 text-left text-xs font-semibold uppercase text-[var(--muted)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <span>Recent activity ({recentJobs.length})</span>
            <span className="text-[var(--foreground)]">{showHistory ? "▾" : "▸"}</span>
          </button>
          {showHistory ? (
            <div className="space-y-2 pl-1">
              {recentJobs.map((job) => (
                <PullJobCard
                  key={job.id}
                  job={job}
                  samplesRef={samplesRef}
                  onCancel={() => {}}
                  cancelling={false}
                />
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {error ? <p className="text-sm text-[var(--error-fg)]">{error}</p> : null}

      <div className="flex items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search models"
          className="w-full max-w-sm rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-4 py-2 text-sm text-[var(--foreground)] outline-none"
        />
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-full border border-[var(--sidebar-border)] px-4 py-2 text-sm text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
        >
          Refresh
        </button>
      </div>

      <ul className="space-y-2">
        {filtered.map((m) => {
          const loaded = loadedNames.includes(m.name);
          return (
            <li
              key={m.name}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)] px-4 py-3"
            >
              <div className="min-w-0">
                <div className="font-medium text-[var(--foreground)]">{m.name}</div>
                {m.parameterSize ? (
                  <div className="text-xs text-[var(--muted)]">{m.parameterSize}</div>
                ) : null}
              </div>
              <div className="flex items-center gap-2 sm:gap-3">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${
                    loaded ? "bg-[var(--success)]/15 text-[var(--success)]" : "bg-[var(--background)] text-[var(--muted)]"
                  }`}
                >
                  {loaded ? "Loaded" : "Idle"}
                </span>
                <button
                  type="button"
                  onClick={() => setDeleteConfirmName(m.name)}
                  className="rounded-full border border-[var(--sidebar-border)] px-3 py-1 text-xs text-[var(--error-fg)] hover:bg-[var(--destructive-bg)]"
                >
                  Delete
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!selectorHidden.has(m.name)}
                  aria-label={
                    selectorHidden.has(m.name)
                      ? `Show ${m.name} in model selectors`
                      : `Hide ${m.name} from model selectors`
                  }
                  disabled={selectorSaving === m.name}
                  onClick={() => void setModelInSelector(m.name, selectorHidden.has(m.name))}
                  className={`settings-switch ${
                    !selectorHidden.has(m.name)
                      ? "bg-[var(--foreground)]"
                      : "bg-[var(--popover)] shadow-[inset_0_0_0_1px_var(--sidebar-border)]"
                  }`}
                >
                  <span
                    className={`settings-switch-thumb ${
                      !selectorHidden.has(m.name)
                        ? "translate-x-5 bg-[var(--background)] ring-1 ring-[var(--sidebar-border)]/40"
                        : "translate-x-0 bg-[var(--surface)] ring-1 ring-[var(--sidebar-border)]"
                    }`}
                    aria-hidden
                  />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {filtered.length === 0 ? <p className="text-sm text-[var(--muted)]">No models match.</p> : null}

      <ConfirmModal
        open={!!deleteConfirmName}
        title="Delete model"
        message={
          deleteConfirmName
            ? `Delete "${deleteConfirmName}" from Ollama? This cannot be undone.`
            : ""
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        danger
        onCancel={() => setDeleteConfirmName(null)}
        onConfirm={async () => {
          const name = deleteConfirmName;
          if (name) await executeDelete(name);
        }}
      />
    </div>
  );
}
