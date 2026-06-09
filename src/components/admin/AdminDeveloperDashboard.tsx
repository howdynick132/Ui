"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { copyTextToClipboard } from "@/lib/clipboard";
import { ConfirmModalPill } from "@/components/UiModal";

// ─── Types ────────────────────────────────────────────────────────────────────

type ActiveRow = {
  id: string;
  startedAt: number;
  elapsedMs: number;
  clientLabel: string;
  method: string;
  routePath: string;
  model: string | null;
  status: string;
  stream: boolean;
  tokensOut: number | null;
  promptTokens: number | null;
  error: string | null;
};

type HistoryRow = {
  id: string;
  createdAt: string;
  endedAt: string | null;
  clientIp: string;
  userAgent: string;
  method: string;
  routePath: string;
  model: string | null;
  status: string;
  stream: boolean;
  tokensOut: number | null;
  promptTokens: number | null;
  durationMs: number | null;
  error: string | null;
};

type Snapshot = {
  gatewayBasePath: string;
  developerOllamaProxyEnabled: boolean;
  developerOllamaProxyLanOnly?: boolean;
  developerOllamaProxyMaxConcurrent: number | null;
  active: ActiveRow[];
  history: HistoryRow[];
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${m}m ${s}s`;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Today";
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

// ─── Status indicator ─────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<string, { color: string; pulse: boolean; label: string }> = {
  generating: { color: "bg-sky-400",    pulse: true,  label: "generating" },
  queued:     { color: "bg-amber-400",  pulse: true,  label: "queued"     },
  completed:  { color: "bg-emerald-400",pulse: false, label: "completed"  },
  failed:     { color: "bg-red-400",    pulse: false, label: "failed"     },
};

function StatusDot({ status }: { status: string }) {
  const cfg = STATUS_CONFIG[status.toLowerCase()] ?? {
    color: "bg-[var(--muted)]/40",
    pulse: false,
    label: status,
  };
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="relative inline-flex h-2 w-2 shrink-0">
        {cfg.pulse && (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${cfg.color}`}
          />
        )}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${cfg.color}`} />
      </span>
      <span className="font-mono text-[11px] font-medium tracking-wide text-[var(--foreground)]/70">
        {cfg.label}
      </span>
    </span>
  );
}

// ─── Toggle ───────────────────────────────────────────────────────────────────

function Toggle({
  enabled,
  disabled,
  onToggle,
}: {
  enabled: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      disabled={disabled}
      onClick={onToggle}
      className={`
        relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full
        transition-colors duration-200 focus-visible:outline-none
        focus-visible:ring-2 focus-visible:ring-[var(--foreground)]/25 focus-visible:ring-offset-1
        disabled:cursor-not-allowed disabled:opacity-40
        ${enabled
          ? "bg-[var(--foreground)]"
          : "bg-[var(--sidebar-border)]"
        }
      `}
    >
      <span
        className={`
          pointer-events-none absolute top-[3px] inline-block h-[22px] w-[22px]
          rounded-full shadow-md transition-transform duration-200
          ${enabled
            ? "translate-x-[22px] bg-[var(--background)]"
            : "translate-x-[3px] bg-[var(--background)]"
          }
        `}
      />
    </button>
  );
}

// ─── Mobile request card (replaces table rows on small screens) ───────────────

function ActiveRequestCard({
  row,
  cancellingId,
  onCancel,
}: {
  row: ActiveRow;
  cancellingId: string | null;
  onCancel: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--sidebar-border)]/60 bg-[var(--background)]/40 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p
            className="truncate font-mono text-xs text-[var(--foreground)]"
            title={row.routePath}
          >
            {row.routePath}
          </p>
          <p className="mt-0.5 truncate text-xs text-[var(--muted)]" title={row.clientLabel}>
            {row.clientLabel}
          </p>
        </div>
        <button
          type="button"
          disabled={cancellingId === row.id}
          onClick={() => onCancel(row.id)}
          className="shrink-0 rounded-lg border border-red-500/30 px-3 py-1.5 text-[11px] font-semibold text-red-400 transition hover:bg-red-500/10 disabled:opacity-40"
        >
          {cancellingId === row.id ? "…" : "Cancel"}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <StatusDot status={row.status} />
        <span className="text-xs text-[var(--muted)]">{formatDuration(row.elapsedMs)}</span>
        <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--muted)]/60">
          {row.method}
        </span>
        {row.model && (
          <span className="text-xs text-[var(--muted)]">{row.model}</span>
        )}
        {row.tokensOut != null && (
          <span className="text-xs tabular-nums text-[var(--muted)]">{row.tokensOut} tok</span>
        )}
      </div>
    </div>
  );
}

function HistoryRequestCard({ row }: { row: HistoryRow }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[var(--sidebar-border)]/60 bg-[var(--background)]/40 p-4">
      <div className="flex items-start justify-between gap-3">
        <p
          className="min-w-0 truncate font-mono text-xs text-[var(--foreground)]"
          title={row.routePath}
        >
          {row.routePath}
        </p>
        <StatusDot status={row.status} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--muted)]">
        <span>
          {formatDate(row.createdAt)}{" "}
          <span className="tabular-nums">{formatTime(row.createdAt)}</span>
        </span>
        {row.clientIp && <span>{row.clientIp}</span>}
        {row.model && <span>{row.model}</span>}
        {row.durationMs != null && <span>{formatDuration(row.durationMs)}</span>}
        {row.tokensOut != null && <span className="tabular-nums">{row.tokensOut} tok</span>}
      </div>
      {row.error && (
        <p className="truncate text-xs text-red-400/80" title={row.error}>
          {row.error}
        </p>
      )}
    </div>
  );
}

// ─── Table (desktop) ──────────────────────────────────────────────────────────

const TH = "py-2.5 px-3 text-left text-[10px] font-semibold uppercase tracking-widest text-[var(--muted)]/50 first:pl-5 last:pr-5";
const TD = "py-3 px-3 align-middle text-sm first:pl-5 last:pr-5";

// ─── Main component ───────────────────────────────────────────────────────────

export function AdminDeveloperDashboard() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copyOk, setCopyOk] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [maxConcDraft, setMaxConcDraft] = useState<string>("");
  const maxConcInit = useRef(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/developer/ollama", { cache: "no-store" });
      if (!r.ok) { setLoadError("Could not load developer gateway status"); return; }
      const j = (await r.json()) as Snapshot & { inflight?: ActiveRow[] };
      setSnap({ ...j, active: j.active ?? j.inflight ?? [] });
      setLoadError(null);
      if (!maxConcInit.current) {
        setMaxConcDraft(
          j.developerOllamaProxyMaxConcurrent != null
            ? String(j.developerOllamaProxyMaxConcurrent)
            : ""
        );
        maxConcInit.current = true;
      }
    } catch { setLoadError("Network error"); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const schedule = () => {
      const ms = document.visibilityState === "visible" ? 400 : 3000;
      return window.setInterval(() => void load(), ms);
    };
    let id = schedule();
    const onVis = () => { window.clearInterval(id); void load(); id = schedule(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);

  const endpointUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}${snap?.gatewayBasePath ?? "/api"}`
      : "";

  const patchConfig = useCallback(async (body: Record<string, unknown>) => {
    setSaving(true);
    try {
      const r = await fetch("/api/admin/app-config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = (await r.json()) as { error?: string };
      if (!r.ok) { setLoadError(j.error ?? "Save failed"); return false; }
      await load();
      return true;
    } catch { setLoadError("Network error"); return false; }
    finally { setSaving(false); }
  }, [load]);

  const onCopyEndpoint = useCallback(async () => {
    try {
      await copyTextToClipboard(endpointUrl);
      setCopyOk(true);
      window.setTimeout(() => setCopyOk(false), 2000);
    } catch { /* ignore */ }
  }, [endpointUrl]);

  const onClearHistory = useCallback(async () => {
    const r = await fetch("/api/admin/developer/ollama/history/clear", { method: "POST" });
    if (r.ok) await load();
  }, [load]);

  const cancelActiveRequest = useCallback(async (id: string) => {
    setCancellingId(id);
    try {
      const r = await fetch("/api/admin/developer/ollama/request/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setLoadError(j.error ?? "Could not cancel request");
        return;
      }
      setLoadError(null);
      await load();
    } catch { setLoadError("Network error"); }
    finally { setCancellingId(null); }
  }, [load]);

  // ── Loading / error states ─────────────────────────────────────────────────

  if (!snap && loadError) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <p className="text-sm text-[var(--muted)]">{loadError}</p>
      </div>
    );
  }

  if (!snap) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      </div>
    );
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
      <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 md:px-8">

        {/* ── Page title ── */}
        <div className="mb-8">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--foreground)]">
            Developer API
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">
            Ollama-compatible HTTP gateway for local network clients.
            LAN-only — non-LAN callers receive HTTP&nbsp;403.
          </p>
        </div>

        {/* ── Error banner ── */}
        {loadError && (
          <div className="mb-6 flex items-center gap-3 rounded-xl border border-red-500/20 bg-red-500/6 px-4 py-3">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-400" />
            <p className="text-sm text-red-400">{loadError}</p>
          </div>
        )}

        <div className="flex flex-col gap-3">

          {/* ══ Gateway toggle ════════════════════════════════════════════════ */}
          <div className="rounded-2xl border border-[var(--sidebar-border)]/70 bg-[var(--inset)]">

            {/* Header row */}
            <div className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
              <div>
                <p className="text-sm font-semibold text-[var(--foreground)]">
                  Ollama HTTP gateway
                </p>
                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  Expose Ollama-compatible endpoints to your LAN
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span
                  className={`text-xs font-medium transition-colors ${
                    snap.developerOllamaProxyEnabled
                      ? "text-emerald-400"
                      : "text-[var(--muted)]"
                  }`}
                >
                  {snap.developerOllamaProxyEnabled ? "On" : "Off"}
                </span>
                <Toggle
                  enabled={snap.developerOllamaProxyEnabled}
                  disabled={saving}
                  onToggle={() =>
                    void patchConfig({
                      developerOllamaProxyEnabled: !snap.developerOllamaProxyEnabled,
                    })
                  }
                />
              </div>
            </div>

            {/* Endpoint URL */}
            <div className="border-t border-[var(--sidebar-border)]/50 px-5 py-4 sm:px-6">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-widest text-[var(--muted)]/60">
                Base URL
              </p>
              <div className="flex gap-2">
                <code className="flex min-w-0 flex-1 items-center overflow-x-auto rounded-xl border border-[var(--sidebar-border)]/50 bg-[var(--background)]/60 px-4 py-2.5 font-mono text-xs text-[var(--foreground)] select-all">
                  {endpointUrl || "…"}
                </code>
                <button
                  type="button"
                  disabled={!endpointUrl}
                  onClick={() => void onCopyEndpoint()}
                  className={`
                    shrink-0 rounded-xl border px-4 py-2.5 text-xs font-medium
                    transition-all disabled:opacity-40
                    ${copyOk
                      ? "border-emerald-500/30 bg-emerald-500/8 text-emerald-400"
                      : "border-[var(--sidebar-border)]/60 bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                    }
                  `}
                >
                  {copyOk ? "Copied ✓" : "Copy"}
                </button>
              </div>
            </div>
          </div>

          {/* ══ Active requests ═══════════════════════════════════════════════ */}
          <div className="rounded-2xl border border-[var(--sidebar-border)]/70 bg-[var(--inset)]">

            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
              <div className="flex items-center gap-2.5">
                <p className="text-sm font-semibold text-[var(--foreground)]">Active</p>
                {snap.active.length > 0 ? (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-sky-400/15 px-1.5 text-[10px] font-bold tabular-nums text-sky-400">
                    {snap.active.length}
                  </span>
                ) : (
                  <span className="text-xs text-[var(--muted)]">—</span>
                )}
              </div>
              {/* Legend — hidden on very small screens */}
              <div className="hidden items-center gap-4 sm:flex">
                {(["queued", "generating"] as const).map((s) => (
                  <div key={s} className="flex items-center gap-1.5">
                    <span className="relative inline-flex h-2 w-2 shrink-0">
                      <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-50 ${STATUS_CONFIG[s].color}`} />
                      <span className={`relative inline-flex h-2 w-2 rounded-full ${STATUS_CONFIG[s].color}`} />
                    </span>
                    <span className="text-xs text-[var(--muted)]">{s}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Mobile cards */}
            {snap.active.length > 0 ? (
              <>
                <div className="flex flex-col gap-2.5 border-t border-[var(--sidebar-border)]/50 px-4 py-4 sm:hidden sm:px-6">
                  {snap.active.map((row) => (
                    <ActiveRequestCard
                      key={row.id}
                      row={row}
                      cancellingId={cancellingId}
                      onCancel={(id) => void cancelActiveRequest(id)}
                    />
                  ))}
                </div>

                {/* Desktop table */}
                <div className="hidden overflow-auto border-t border-[var(--sidebar-border)]/50 sm:block" style={{ maxHeight: "min(26rem, 48vh)" }}>
                  <table className="w-full min-w-[600px] border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[var(--sidebar-border)]/40 [&_th]:sticky [&_th]:top-0 [&_th]:z-[1] [&_th]:bg-[var(--inset)] [&_th]:backdrop-blur-sm">
                        <th className={TH}>Status</th>
                        <th className={TH}>Elapsed</th>
                        <th className={TH}>Client</th>
                        <th className={TH}>Method / Route</th>
                        <th className={TH}>Model</th>
                        <th className={TH}>Tokens</th>
                        <th className={`${TH} text-right`} />
                      </tr>
                    </thead>
                    <tbody>
                      {snap.active.map((row) => (
                        <tr
                          key={row.id}
                          className="border-b border-[var(--sidebar-border)]/30 transition-colors last:border-0 hover:bg-[var(--surface-hover)]/15"
                        >
                          <td className={TD}><StatusDot status={row.status} /></td>
                          <td className={`${TD} tabular-nums text-xs text-[var(--muted)]`}>
                            {formatDuration(row.elapsedMs)}
                          </td>
                          <td className={`${TD} max-w-[160px] truncate text-xs text-[var(--muted)]`} title={row.clientLabel}>
                            {row.clientLabel}
                          </td>
                          <td className={TD}>
                            <div className="flex flex-col gap-0.5">
                              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]/50">
                                {row.method}
                              </span>
                              <span className="font-mono text-xs text-[var(--foreground)]">
                                {row.routePath}
                              </span>
                            </div>
                          </td>
                          <td className={`${TD} text-xs text-[var(--muted)]`}>{row.model ?? "—"}</td>
                          <td className={`${TD} tabular-nums text-xs text-[var(--muted)]`}>
                            {row.tokensOut ?? "—"}
                          </td>
                          <td className={`${TD} text-right`}>
                            <button
                              type="button"
                              disabled={cancellingId === row.id}
                              onClick={() => void cancelActiveRequest(row.id)}
                              className="rounded-lg border border-red-500/25 px-2.5 py-1.5 text-[11px] font-semibold text-red-400 transition hover:bg-red-500/10 disabled:opacity-40"
                            >
                              {cancellingId === row.id ? "…" : "Cancel"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="border-t border-[var(--sidebar-border)]/50 px-5 py-10 text-center sm:px-6">
                <p className="text-xs text-[var(--muted)]">No active requests</p>
              </div>
            )}
          </div>

          {/* ══ History ═══════════════════════════════════════════════════════ */}
          <div className="rounded-2xl border border-[var(--sidebar-border)]/70 bg-[var(--inset)]">

            {/* Collapsible header */}
            <button
              type="button"
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen((o) => !o)}
              className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition hover:bg-[var(--surface-hover)]/10 sm:px-6"
            >
              <div className="flex items-center gap-2.5">
                <p className="text-sm font-semibold text-[var(--foreground)]">History</p>
                {snap.history.length > 0 && (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--surface)] px-1.5 text-[10px] font-bold tabular-nums text-[var(--muted)]">
                    {snap.history.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {/* Clear button — stop propagation so it doesn't toggle the accordion */}
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); setClearOpen(true); }}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); setClearOpen(true); }}}
                  className="rounded-lg border border-[var(--sidebar-border)]/60 px-3 py-1.5 text-[11px] font-medium text-[var(--muted)] transition hover:text-[var(--foreground)]"
                >
                  Clear
                </span>
                <svg
                  viewBox="0 0 12 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={`h-3.5 w-3.5 shrink-0 text-[var(--muted)] transition-transform duration-200 ${
                    historyOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden
                >
                  <path d="M2 4.5L6 8l4-3.5" />
                </svg>
              </div>
            </button>

            {historyOpen && (
              <>
                {snap.history.length === 0 ? (
                  <div className="border-t border-[var(--sidebar-border)]/50 px-5 py-10 text-center sm:px-6">
                    <p className="text-xs text-[var(--muted)]">No history yet</p>
                  </div>
                ) : (
                  <>
                    {/* Mobile cards */}
                    <div className="flex flex-col gap-2.5 border-t border-[var(--sidebar-border)]/50 px-4 py-4 sm:hidden">
                      {snap.history.map((row) => (
                        <HistoryRequestCard key={row.id} row={row} />
                      ))}
                    </div>

                    {/* Desktop table */}
                    <div
                      className="hidden overflow-auto border-t border-[var(--sidebar-border)]/50 sm:block"
                      style={{ maxHeight: "min(28rem, 50vh)" }}
                    >
                      <table className="w-full min-w-[700px] border-collapse text-left">
                        <thead>
                          <tr className="border-b border-[var(--sidebar-border)]/40 [&_th]:sticky [&_th]:top-0 [&_th]:z-[1] [&_th]:bg-[var(--inset)] [&_th]:backdrop-blur-sm">
                            <th className={TH}>Time</th>
                            <th className={TH}>Status</th>
                            <th className={TH}>Client</th>
                            <th className={TH}>Route</th>
                            <th className={TH}>Model</th>
                            <th className={TH}>Duration</th>
                            <th className={TH}>Tokens</th>
                            <th className={TH}>Error</th>
                          </tr>
                        </thead>
                        <tbody>
                          {snap.history.map((row) => (
                            <tr
                              key={row.id}
                              className="border-b border-[var(--sidebar-border)]/30 transition-colors last:border-0 hover:bg-[var(--surface-hover)]/15"
                            >
                              <td className={`${TD} whitespace-nowrap`}>
                                <div className="flex flex-col gap-0.5">
                                  <span className="text-[11px] text-[var(--foreground)]/70">
                                    {formatDate(row.createdAt)}
                                  </span>
                                  <span className="tabular-nums text-[11px] text-[var(--muted)]">
                                    {formatTime(row.createdAt)}
                                  </span>
                                </div>
                              </td>
                              <td className={TD}><StatusDot status={row.status} /></td>
                              <td
                                className={`${TD} max-w-[140px] truncate text-xs text-[var(--muted)]`}
                                title={row.clientIp}
                              >
                                {row.clientIp || "—"}
                              </td>
                              <td className={`${TD} font-mono text-xs text-[var(--foreground)]`}>
                                {row.routePath}
                              </td>
                              <td className={`${TD} text-xs text-[var(--muted)]`}>{row.model ?? "—"}</td>
                              <td className={`${TD} tabular-nums text-xs text-[var(--muted)]`}>
                                {row.durationMs != null ? formatDuration(row.durationMs) : "—"}
                              </td>
                              <td className={`${TD} tabular-nums text-xs text-[var(--muted)]`}>
                                {row.tokensOut ?? "—"}
                              </td>
                              <td
                                className={`${TD} max-w-[180px] truncate text-xs ${
                                  row.error ? "text-red-400/80" : "text-[var(--muted)]"
                                }`}
                                title={row.error ?? ""}
                              >
                                {row.error ?? "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </>
            )}
          </div>

          {/* ══ Advanced ══════════════════════════════════════════════════════ */}
          <div className="rounded-2xl border border-[var(--sidebar-border)]/70 bg-[var(--inset)]">
            <div className="px-5 py-4 sm:px-6">
              <p className="text-sm font-semibold text-[var(--foreground)]">Advanced</p>
            </div>
            <div className="border-t border-[var(--sidebar-border)]/50 px-5 py-5 sm:px-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-8">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-[var(--foreground)]">
                    Max concurrent upstream forwards
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                    Leave blank for no limit. Requests waiting for a slot are not
                    shown as{" "}
                    <code className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px]">
                      queued
                    </code>{" "}
                    in request status.
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={64}
                    placeholder="∞"
                    value={maxConcDraft}
                    onChange={(e) => setMaxConcDraft(e.target.value)}
                    className="w-24 rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2 text-center text-sm tabular-nums text-[var(--foreground)] placeholder:text-[var(--muted)]/50 focus:outline-none focus:ring-1 focus:ring-[var(--foreground)]/20"
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      const t = maxConcDraft.trim();
                      const n = t === "" ? null : parseInt(t, 10);
                      if (n !== null && (!Number.isFinite(n) || n < 1 || n > 64)) return;
                      void patchConfig({ developerOllamaProxyMaxConcurrent: n }).then((ok) => {
                        if (ok) setMaxConcDraft(n == null ? "" : String(n));
                      });
                    }}
                    className="rounded-xl border border-[var(--sidebar-border)]/60 bg-[var(--surface)] px-4 py-2 text-xs font-medium text-[var(--foreground)] transition hover:bg-[var(--surface-hover)] disabled:opacity-40"
                  >
                    {saving ? "Saving…" : "Save"}
                  </button>
                </div>
              </div>
            </div>
          </div>

        </div>{/* /gap stack */}
      </div>{/* /max-w container */}

      <ConfirmModalPill
        open={clearOpen}
        title="Clear history?"
        message="Remove completed and failed gateway rows from the database. Active requests are not affected."
        confirmLabel="Clear"
        danger
        onCancel={() => setClearOpen(false)}
        onConfirm={async () => { await onClearHistory(); }}
      />
    </div>
  );
}
