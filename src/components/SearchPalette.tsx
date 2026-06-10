"use client";

import { useRouter, usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import { UserMessageBubble } from "@/components/UserMessageBubble";
import { ConfirmModal } from "@/components/UiModal";
import type { PullJobDTO } from "@/components/admin/AdminModelsPanel";
import { InlinePullProgress } from "@/components/GetModelsModal";
import { useShellUser } from "@/contexts/shell-user-context";
import { useUserSettingsContext } from "@/contexts/user-settings-context";
import {
  type ChatListItem,
  groupChatsByTimeSection,
  paletteListTimestamp,
} from "@/lib/chat-time-sections";
import { AiStatusRingSpinner, AiStatusShimmerText } from "@/components/AiStatusScan";
import { NewChatIcon, SearchIcon } from "@/components/sidebar-icons";
import { normalizeLoginIdentifier } from "@/lib/login-identifier";
import { readResponseJson } from "@/lib/read-response-json";
import {
  SMART_SEARCH_DEFAULT_MODEL_NAME,
  SMART_SEARCH_RECENCY,
  SMART_SEARCH_RECENCY_LABELS,
  type SmartSearchBuckets,
  type SmartSearchRecency,
} from "@/lib/smart-search-shared";

type Msg = { id?: string; role: string; content: string; attachmentsMeta?: string | null };

const PREVIEW_MESSAGE_TAIL = 24;

/** For UI labels, e.g. `gemma4:e2b` → `Gemma4:e2b` */
function ollamaModelLabel(name: string): string {
  const t = name.trim();
  if (!t) return t;
  return t[0]!.toUpperCase() + t.slice(1);
}

function ChatPreviewTranscript({
  messages,
  modelName,
  loading,
}: {
  messages: Msg[];
  modelName: string;
  loading: boolean;
}) {
  const tail = useMemo(() => messages.slice(-PREVIEW_MESSAGE_TAIL), [messages]);
  const hiddenEarlier = messages.length > PREVIEW_MESSAGE_TAIL;

  if (loading) {
    return <p className="mt-5 text-base text-[var(--muted)]">Loading…</p>;
  }
  if (!tail.length) {
    return <p className="mt-5 text-base text-[var(--muted)]">No messages yet.</p>;
  }

  return (
    <div className="mt-5 flex flex-col gap-5">
      {hiddenEarlier ? (
        <p className="text-center text-xs text-[var(--muted)]">
          … {messages.length - PREVIEW_MESSAGE_TAIL} older messages
        </p>
      ) : null}
      {tail.map((m, i) => {
        const key = m.id ?? `preview-${i}-${m.role}`;
        if (m.role === "user") {
          return (
            <div key={key} className="flex justify-end">
              <div className="max-w-[min(100%,90%)]">
                <UserMessageBubble
                  className="!max-w-none"
                  content={m.content}
                  attachmentsMeta={m.attachmentsMeta}
                />
              </div>
            </div>
          );
        }
        if (m.role === "assistant") {
          return (
            <div key={key}>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold leading-tight text-[var(--foreground)]">
                  {modelName}
                </div>
                <div className="mt-2">
                  <ChatMarkdown content={m.content} />
                </div>
              </div>
            </div>
          );
        }
        return (
          <div
            key={key}
            className="rounded-lg border border-dashed border-[var(--sidebar-border)] px-3 py-2 text-xs text-[var(--muted)]"
          >
            <span className="font-semibold uppercase">{m.role}</span>
            <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{m.content}</p>
          </div>
        );
      })}
    </div>
  );
}

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6h14zM10 11v6M14 11v6" strokeLinecap="round" />
    </svg>
  );
}

function InfoCircleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
    </svg>
  );
}

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
    </svg>
  );
}

function SparklesIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.847a4.5 4.5 0 003.09 3.09L15.75 12l-2.847.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z"
      />
    </svg>
  );
}

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Themed picker: avoids native OS select chrome (harsh borders, system blue highlight). */
function SmartRecencyCombobox({
  value,
  onChange,
  disabled,
  labelledBy,
  invalidFlash,
}: {
  value: SmartSearchRecency | null;
  onChange: (v: SmartSearchRecency) => void;
  disabled?: boolean;
  labelledBy: string;
  /** Brief red outline when user tries to search without choosing recency. */
  invalidFlash?: boolean;
}) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setLayout(null);
      return;
    }
    function place() {
      const el = wrapRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const gap = 6;
      const top = r.bottom + gap;
      const maxHeight = Math.min(220, Math.max(120, vh - top - 16));
      setLayout({ top, left: r.left, width: r.width, maxHeight });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (wrapRef.current?.contains(t)) return;
      if (panelRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const displayLabel =
    value === null ? "When did you last use it?" : SMART_SEARCH_RECENCY_LABELS[value];

  return (
    <div
      ref={wrapRef}
      className={`relative rounded-xl transition-[box-shadow] duration-200 ${
        invalidFlash ? "shadow-[0_0_0_2px_var(--error-fg)]" : ""
      }`}
    >
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-labelledby={labelledBy}
        onClick={() => {
          if (!disabled) setOpen((o) => !o);
        }}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--sidebar-border)] bg-[var(--inset)] px-3 py-2.5 text-left text-sm outline-none transition hover:border-[var(--muted)]/35 hover:bg-[var(--surface-hover)] focus-visible:border-[var(--sidebar-border)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-45"
      >
        <span
          className={
            value === null ? "text-[var(--muted)]" : "font-medium text-[var(--foreground)]"
          }
        >
          {displayLabel}
        </span>
        <ChevronDownIcon
          className={`shrink-0 text-[var(--muted)] transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {typeof document !== "undefined" && open && layout
        ? createPortal(
            <div
              ref={panelRef}
              id={listboxId}
              role="listbox"
              aria-labelledby={labelledBy}
              className="fixed z-[var(--z-modal-nested)] origin-top overflow-y-auto overflow-x-hidden rounded-xl border border-[var(--sidebar-border)] bg-[var(--panel)] py-1 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.45)] [animation:scale-in_150ms_ease-out]"
              style={{
                top: layout.top,
                left: layout.left,
                width: layout.width,
                maxHeight: layout.maxHeight,
              }}
            >
              {SMART_SEARCH_RECENCY.map((key) => {
                const selected = value === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onChange(key);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center gap-2 border-l-[3px] py-2.5 pr-3 pl-[calc(0.75rem-3px)] text-left text-sm transition-colors ${
                      selected
                        ? "border-l-[var(--foreground)] bg-[var(--popover-hover)] font-medium text-[var(--foreground)]"
                        : "border-l-transparent text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                    }`}
                  >
                    <span className="min-w-0 flex-1">{SMART_SEARCH_RECENCY_LABELS[key]}</span>
                    {selected ? (
                      <span className="shrink-0 text-[var(--muted)]" aria-hidden>
                        ✓
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

type PaletteSection = {
  label: string;
  chats: ChatListItem[];
  headerVariant?: "smart" | "default";
};

/** Category strip: vertical bar + bold caps label (subtle chromatic edge). */
function SmartSearchSectionHeader({ label }: { label: string }) {
  return (
    <div className="mb-1 flex min-h-[1rem] items-stretch gap-2 px-0.5">
      <div className="w-[3px] shrink-0 self-stretch rounded-full bg-[var(--muted)]/80" aria-hidden />
      <span className="self-center text-[11px] font-bold uppercase text-[var(--muted)]">
        {label}
      </span>
    </div>
  );
}

export function SearchPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const inputRef = useRef<HTMLInputElement>(null);
  const smartInputRef = useRef<HTMLInputElement>(null);
  const smartWarmupAbortRef = useRef<AbortController | null>(null);
  const smartSearchAbortRef = useRef<AbortController | null>(null);
  /** Bumped when a smart-search request is superseded, aborted, or smart search is closed — stale responses must not apply. */
  const smartSearchGenRef = useRef(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const flatChatsRef = useRef<ChatListItem[]>([]);
  const highlightRef = useRef(0);
  const deleteOpenRef = useRef(false);
  const smartExpandedRef = useRef(false);

  const [query, setQuery] = useState("");
  const [chats, setChats] = useState<ChatListItem[]>([]);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [previewMessages, setPreviewMessages] = useState<Msg[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [showMeta, setShowMeta] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ChatListItem | null>(null);

  const [smartExpanded, setSmartExpanded] = useState(false);
  const [smartQuery, setSmartQuery] = useState("");
  const [smartWarmup, setSmartWarmup] = useState(false);
  const [smartWarmupError, setSmartWarmupError] = useState<string | null>(null);
  const [smartRanking, setSmartRanking] = useState(false);
  const [smartBuckets, setSmartBuckets] = useState<SmartSearchBuckets | null>(null);
  const [smartRunError, setSmartRunError] = useState<string | null>(null);
  /** True if any batch used keyword fallback (Ollama error or unparseable JSON). */
  const [smartSearchFallback, setSmartSearchFallback] = useState(false);
  const [smartRecency, setSmartRecency] = useState<SmartSearchRecency | null>(null);
  /** Per-batch fill 0–1 while smart search runs; length matches batch count. */
  const [batchProgress, setBatchProgress] = useState<number[]>([]);
  const [recencyInvalidFlash, setRecencyInvalidFlash] = useState(false);
  const smartRecencyLabelId = useId();

  const [smartInstallPoll, setSmartInstallPoll] = useState(false);
  const [smartPullJob, setSmartPullJob] = useState<PullJobDTO | null>(null);
  const [pullStartBusy, setPullStartBusy] = useState(false);
  const [cancelPullId, setCancelPullId] = useState<string | null>(null);
  /** Resolved server-side; matches `SMART_SEARCH_MODEL` when set. */
  const [smartSearchOllamaModel, setSmartSearchOllamaModel] = useState<string>(SMART_SEARCH_DEFAULT_MODEL_NAME);
  const shellUser = useShellUser();
  const settingsCtx = useUserSettingsContext();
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

  const loadChats = useCallback(async () => {
    try {
      const r = await fetch("/api/chats");
      if (!r.ok) return;
      const d = (await r.json()) as { chats?: ChatListItem[] };
      setChats(d.chats ?? []);
    } catch {
      /* ignore */
    }
  }, []);

  const closeSmartSearch = useCallback(() => {
    smartWarmupAbortRef.current?.abort();
    smartWarmupAbortRef.current = null;
    smartSearchAbortRef.current?.abort();
    smartSearchAbortRef.current = null;
    smartSearchGenRef.current += 1;
    setSmartExpanded(false);
    setSmartQuery("");
    setSmartWarmup(false);
    setSmartWarmupError(null);
    setSmartRanking(false);
    setSmartBuckets(null);
    setSmartRunError(null);
    setSmartSearchFallback(false);
    setSmartRecency(null);
    setBatchProgress([]);
    setRecencyInvalidFlash(false);
    setSmartInstallPoll(false);
    setSmartPullJob(null);
    setPullStartBusy(false);
    setCancelPullId(null);
    setSmartSearchOllamaModel(SMART_SEARCH_DEFAULT_MODEL_NAME);
  }, []);

  const expandSmartSearch = useCallback(() => {
    smartSearchAbortRef.current?.abort();
    smartSearchAbortRef.current = null;
    smartSearchGenRef.current += 1;
    setSmartRanking(false);
    setSmartExpanded(true);
    setSmartWarmupError(null);
    setSmartRunError(null);
    setSmartBuckets(null);
    setSmartSearchFallback(false);
    setSmartRecency("month");
    setBatchProgress([]);
    setRecencyInvalidFlash(false);
    setSmartInstallPoll(false);
    setSmartPullJob(null);
    setPullStartBusy(false);
    setCancelPullId(null);
    setSmartSearchOllamaModel(SMART_SEARCH_DEFAULT_MODEL_NAME);
  }, []);

  const cancelSmartSearchPull = useCallback(async (jobId: string) => {
    setCancelPullId(jobId);
    try {
      const r = await fetch("/api/admin/ollama/pull/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      });
      if (r.ok) {
        setSmartInstallPoll(false);
        setSmartPullJob(null);
        setSmartWarmupError("Download cancelled.");
      }
    } catch {
      /* ignore */
    } finally {
      setCancelPullId(null);
    }
  }, []);

  /** When Smart search is expanded, load the model; if missing, start a server pull job (all users can follow progress in DB). */
  useEffect(() => {
    if (!open) {
      setSmartInstallPoll(false);
      smartWarmupAbortRef.current?.abort();
      return;
    }
    if (!smartExpanded) {
      return;
    }

    const ac = new AbortController();
    smartWarmupAbortRef.current?.abort();
    smartWarmupAbortRef.current = ac;
    let cancelled = false;

    setSmartWarmup(true);
    setSmartWarmupError(null);

    void (async () => {
      try {
        const r = await fetch("/api/chats/smart-search/warmup", {
          method: "POST",
          signal: ac.signal,
        });
        const d = await readResponseJson<{
          ok?: boolean;
          model?: string;
          reason?: string;
          error?: string;
          job?: PullJobDTO;
        }>(r, {});

        if (typeof d.model === "string" && d.model.trim()) {
          setSmartSearchOllamaModel(d.model.trim());
        }

        if (ac.signal.aborted || cancelled) return;

        if (!r.ok) {
          setSmartInstallPoll(false);
          setSmartPullJob(null);
          setPullStartBusy(false);
          setSmartWarmupError(
            (typeof d.error === "string" && d.error) || "Could not reach Ollama or load the model"
          );
          return;
        }

        if (d.ok) {
          setSmartInstallPoll(false);
          setSmartPullJob(null);
          setPullStartBusy(false);
          if (!ac.signal.aborted) {
            window.requestAnimationFrame(() => smartInputRef.current?.focus());
          }
          return;
        }

        if (d.reason === "load_failed") {
          setSmartInstallPoll(false);
          setSmartPullJob(null);
          setPullStartBusy(false);
          setSmartWarmupError(
            (typeof d.error === "string" && d.error) || "Ollama did not load the model"
          );
          return;
        }

        if (d.reason === "not_installed") {
          if (d.job) {
            setSmartPullJob(d.job);
            setSmartInstallPoll(true);
            setPullStartBusy(false);
            return;
          }
          setPullStartBusy(true);
          const st = await fetch("/api/admin/ollama/pull/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: d.model ?? SMART_SEARCH_DEFAULT_MODEL_NAME }),
            signal: ac.signal,
          });
          const stD = await readResponseJson<{ job?: PullJobDTO; error?: string }>(st, {});

          if (ac.signal.aborted || cancelled) return;
          setPullStartBusy(false);

          if (!st.ok) {
            setSmartInstallPoll(false);
            setSmartPullJob(null);
            setSmartWarmupError(
              (typeof stD.error === "string" && stD.error) || "Could not start model download"
            );
            return;
          }
          if (stD.job) {
            setSmartPullJob(stD.job);
            setSmartInstallPoll(true);
          } else {
            setSmartInstallPoll(false);
            setSmartWarmupError("Could not start model download (no job id).");
          }
        }
      } catch (e) {
        if (ac.signal.aborted || cancelled) return;
        setSmartInstallPoll(false);
        setSmartPullJob(null);
        setPullStartBusy(false);
        setSmartWarmupError(e instanceof Error ? e.message : "Could not load model");
      } finally {
        // Always clear — previously we skipped on abort, which could leave the UI stuck "loading" forever.
        setSmartWarmup(false);
      }
    })();

    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [open, smartExpanded]);

  /** While a pull is in progress, read shared job state (works across tabs/devices). */
  useEffect(() => {
    if (!open || !smartExpanded || !smartInstallPoll) return;

    const sync = async () => {
      if (!open || !smartExpanded) return;
      const name = smartSearchOllamaModel;
      try {
        const jr = await fetch("/api/admin/ollama/pull/jobs", { cache: "no-store" });
        if (!jr.ok) return;
        const jdata = await readResponseJson<{
          active?: PullJobDTO[];
          recent?: PullJobDTO[];
        }>(jr, {});
        const active = jdata.active?.find((j) => j.modelName === name);
        if (active) {
          setSmartPullJob(active);
          return;
        }
        // No row in "pulling" — the download may have finished; confirm with warmup before treating as failure.
        const wr = await fetch("/api/chats/smart-search/warmup", { method: "POST" });
        const w = await readResponseJson<{
          ok?: boolean;
          reason?: string;
          error?: string;
          job?: PullJobDTO;
        }>(wr, {});

        if (wr.ok && w.ok) {
          setSmartInstallPoll(false);
          setSmartPullJob(null);
          setSmartWarmupError(null);
          window.requestAnimationFrame(() => smartInputRef.current?.focus());
          return;
        }
        if (w.reason === "not_installed" && w.job) {
          setSmartPullJob(w.job);
          setSmartInstallPoll(true);
          return;
        }
        if (w.reason === "load_failed") {
          setSmartInstallPoll(false);
          setSmartPullJob(null);
          setSmartWarmupError((typeof w.error === "string" && w.error) || "Ollama did not load the model");
          return;
        }
        const recentFail = jdata.recent?.find(
          (j) => j.modelName === name && (j.status === "failed" || j.status === "cancelled")
        );
        if (recentFail) {
          setSmartInstallPoll(false);
          setSmartPullJob(null);
          setSmartWarmupError(
            (typeof recentFail.error === "string" && recentFail.error) ||
              `Model download ${recentFail.status}.`
          );
          return;
        }
        if (w.reason === "not_installed" && !w.job) {
          setSmartInstallPoll(true);
        }
        if (typeof w.error === "string" && w.error) {
          setSmartInstallPoll(false);
          setSmartPullJob(null);
          setSmartWarmupError(w.error);
        }
      } catch {
        /* ignore */
      }
    };

    void sync();
    const interval = setInterval(() => {
      void sync();
    }, 1500);
    return () => clearInterval(interval);
  }, [open, smartExpanded, smartInstallPoll, smartSearchOllamaModel]);

  const submitSmartSearch = useCallback(async () => {
    // Prefer the live <input> value: fast click after typing can run before React re-renders, leaving smartQuery stale.
    const fromDom =
      typeof document !== "undefined" && smartInputRef.current
        ? smartInputRef.current.value
        : smartQuery;
    const q = fromDom.trim();
    if (q && q !== smartQuery) setSmartQuery(q);
    if (!q || !smartRecency) return;

    smartSearchAbortRef.current?.abort();
    const ac = new AbortController();
    smartSearchAbortRef.current = ac;
    const gen = ++smartSearchGenRef.current;

    setSmartRunError(null);
    setSmartBuckets(null);
    setSmartSearchFallback(false);
    setBatchProgress([]);
    setSmartRanking(true);

    let activeInterval: ReturnType<typeof setInterval> | null = null;
    const clearTick = () => {
      if (activeInterval !== null) {
        clearInterval(activeInterval);
        activeInterval = null;
      }
    };

    try {
      const metaRes = await fetch("/api/chats/smart-search/meta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recency: smartRecency }),
        signal: ac.signal,
      });
      if (ac.signal.aborted || gen !== smartSearchGenRef.current) return;
      if (!metaRes.ok) {
        const err = (await metaRes.json().catch(() => ({}))) as { error?: string };
        setSmartRunError(err.error ?? "Smart search failed");
        return;
      }
      const meta = (await metaRes.json()) as { orderedIds: string[]; batchCount: number };
      const { orderedIds, batchCount } = meta;

      if (batchCount === 0) {
        setSmartBuckets({ exact: [], similar: [], unrelated: [] });
        setSmartSearchFallback(false);
        setHighlightIndex(0);
        return;
      }

      setBatchProgress(Array.from({ length: batchCount }, () => 0));

      const gatheredExact: string[] = [];
      const gatheredSimilar: string[] = [];
      let anyBatchFallback = false;

      for (let i = 0; i < batchCount; i++) {
        if (ac.signal.aborted || gen !== smartSearchGenRef.current) return;
        clearTick();

        setBatchProgress((prev) => {
          const n = [...prev];
          n[i] = 0.06;
          return n;
        });

        let sub = 0.1;
        activeInterval = setInterval(() => {
          sub = Math.min(0.88, sub + 0.035);
          setBatchProgress((prev) => {
            const n = [...prev];
            if (n[i] < 0.88) n[i] = sub;
            return n;
          });
        }, 160);

        try {
          const br = await fetch("/api/chats/smart-search/batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query: q, recency: smartRecency, batchIndex: i }),
            signal: ac.signal,
          });
          if (ac.signal.aborted || gen !== smartSearchGenRef.current) return;
          if (!br.ok) {
            clearTick();
            const err = (await br.json().catch(() => ({}))) as { error?: string };
            setSmartRunError(err.error ?? "Smart search failed");
            return;
          }
          const d = (await br.json()) as {
            exact?: string[];
            similar?: string[];
            fallback?: boolean;
          };
          if (d.fallback) anyBatchFallback = true;
          gatheredExact.push(...(Array.isArray(d.exact) ? d.exact : []));
          gatheredSimilar.push(...(Array.isArray(d.similar) ? d.similar : []));
        } finally {
          clearTick();
        }

        setBatchProgress((prev) => {
          const n = [...prev];
          n[i] = 1;
          return n;
        });
      }

      if (gen !== smartSearchGenRef.current) return;

      const exactSet = new Set<string>();
      const exactOrdered: string[] = [];
      for (const id of gatheredExact) {
        if (typeof id === "string" && !exactSet.has(id)) {
          exactSet.add(id);
          exactOrdered.push(id);
        }
      }
      const picked = new Set(exactOrdered);
      const similarOrdered: string[] = [];
      for (const id of gatheredSimilar) {
        if (typeof id === "string" && !picked.has(id)) {
          picked.add(id);
          similarOrdered.push(id);
        }
      }
      const unrelated = orderedIds.filter((id) => !picked.has(id));

      setSmartBuckets({
        exact: exactOrdered,
        similar: similarOrdered,
        unrelated,
      });
      setSmartSearchFallback(anyBatchFallback);
      setHighlightIndex(0);
    } catch (e) {
      if (ac.signal.aborted || (e instanceof Error && e.name === "AbortError")) return;
      if (gen !== smartSearchGenRef.current) return;
      setSmartRunError("Network error");
    } finally {
      clearTick();
      if (gen === smartSearchGenRef.current) {
        setSmartRanking(false);
      }
    }
  }, [smartQuery, smartRecency]);

  const pulseRecencyHint = useCallback(() => {
    setRecencyInvalidFlash(true);
    window.setTimeout(() => setRecencyInvalidFlash(false), 750);
  }, []);

  const smartSearchModelPending =
    smartWarmup ||
    pullStartBusy ||
    (smartPullJob !== null && smartPullJob.status === "pulling");

  const tryRunSmartSearch = useCallback(() => {
    if (smartSearchModelPending || smartRanking) return;
    const fromDom =
      typeof document !== "undefined" && smartInputRef.current
        ? smartInputRef.current.value
        : smartQuery;
    const q = fromDom.trim();
    if (!q) return;
    if (smartRecency === null) {
      setSmartRunError("Choose “last activity in that chat” above, then search again.");
      pulseRecencyHint();
      return;
    }
    void submitSmartSearch();
  }, [
    smartSearchModelPending,
    smartRanking,
    smartQuery,
    smartRecency,
    submitSmartSearch,
    pulseRecencyHint,
    setSmartRunError,
  ]);

  useEffect(() => {
    if (!open) {
      smartWarmupAbortRef.current?.abort();
      smartWarmupAbortRef.current = null;
      smartSearchAbortRef.current?.abort();
      smartSearchAbortRef.current = null;
      smartSearchGenRef.current += 1;
      setSmartWarmup(false);
      setSmartRanking(false);
      setSmartInstallPoll(false);
      setSmartPullJob(null);
      setPullStartBusy(false);
      setSmartSearchOllamaModel(SMART_SEARCH_DEFAULT_MODEL_NAME);
      return;
    }
    setQuery("");
    setHighlightIndex(0);
    setShowMeta(false);
    void loadChats();
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [open, loadChats]);

  const filteredChats = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter((c) => c.title.toLowerCase().includes(q));
  }, [chats, query]);

  const listChats = useMemo(() => {
    if (!smartBuckets) return filteredChats;
    const byId = new Map(filteredChats.map((c) => [c.id, c]));
    const flatIds = [...smartBuckets.exact, ...smartBuckets.similar, ...smartBuckets.unrelated];
    const ordered: ChatListItem[] = [];
    for (const id of flatIds) {
      const c = byId.get(id);
      if (c) ordered.push(c);
    }
    for (const c of filteredChats) {
      if (!ordered.some((x) => x.id === c.id)) ordered.push(c);
    }
    return ordered;
  }, [filteredChats, smartBuckets]);

  /** Smart search is on but the user has not run a meaning search yet — hide chat list. */
  const smartMeaningAwaitingSearch = smartExpanded && smartBuckets === null;

  const sections: PaletteSection[] = useMemo(() => {
    if (smartMeaningAwaitingSearch) return [];
    if (smartBuckets) {
      const byId = new Map(filteredChats.map((c) => [c.id, c]));
      const toItems = (ids: string[]) =>
        ids.map((id) => byId.get(id)).filter((c): c is ChatListItem => !!c);
      const spec = [
        { label: "Exact match", ids: smartBuckets.exact },
        { label: "Similar", ids: smartBuckets.similar },
        { label: "No relation", ids: smartBuckets.unrelated },
      ] as const;
      return spec
        .map((s) => ({
          label: s.label,
          chats: toItems(s.ids),
          headerVariant: "smart" as const,
        }))
        .filter((s) => s.chats.length > 0);
    }
    return groupChatsByTimeSection(listChats).map((s) => ({
      ...s,
      headerVariant: "default" as const,
    }));
  }, [listChats, smartBuckets, smartMeaningAwaitingSearch, filteredChats]);

  smartExpandedRef.current = smartExpanded;

  const flatChats = useMemo(() => sections.flatMap((s) => s.chats), [sections]);

  const indexById = useMemo(() => {
    const m = new Map<string, number>();
    flatChats.forEach((c, i) => m.set(c.id, i));
    return m;
  }, [flatChats]);

  flatChatsRef.current = flatChats;
  highlightRef.current = highlightIndex;
  deleteOpenRef.current = !!deleteTarget;

  const safeIndex =
    flatChats.length === 0 ? 0 : Math.min(highlightIndex, flatChats.length - 1);
  const selectedChat = flatChats[safeIndex] ?? null;

  useEffect(() => {
    if (highlightIndex > 0 && highlightIndex >= flatChats.length) {
      setHighlightIndex(Math.max(0, flatChats.length - 1));
    }
  }, [flatChats.length, highlightIndex]);

  useEffect(() => {
    if (!open || !selectedChat) {
      setPreviewMessages([]);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    void (async () => {
      try {
        const r = await fetch(`/api/chats/${selectedChat.id}/messages`);
        if (!r.ok || cancelled) return;
        const d = (await r.json()) as { messages?: Msg[] };
        if (!cancelled) setPreviewMessages(d.messages ?? []);
      } catch {
        if (!cancelled) setPreviewMessages([]);
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, selectedChat?.id, selectedChat]);

  useEffect(() => {
    if (!selectedChat) return;
    const el = rowRefs.current.get(selectedChat.id);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedChat?.id, selectedChat, safeIndex]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        if (deleteOpenRef.current) {
          setDeleteTarget(null);
          return;
        }
        if (smartExpandedRef.current) {
          closeSmartSearch();
          return;
        }
        onClose();
        return;
      }
      const dialog = dialogRef.current;
      if (!dialog?.contains(e.target as Node)) return;

      /** List navigation (arrows/Enter→open) must not run while the smart-meaning field is focused. */
      const smartIn = smartInputRef.current;
      if (
        smartIn &&
        (e.target === smartIn || smartIn === document.activeElement) &&
        (e.key === "Enter" ||
          e.key === "NumpadEnter" ||
          e.key === "ArrowDown" ||
          e.key === "ArrowUp")
      ) {
        return;
      }

      const fc = flatChatsRef.current;
      const len = fc.length;

      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && len > 0) {
        e.preventDefault();
        if (e.key === "ArrowDown") {
          setHighlightIndex((i) => Math.min(i + 1, len - 1));
        } else {
          setHighlightIndex((i) => Math.max(i - 1, 0));
        }
        return;
      }

      if ((e.key === "Enter" || e.key === "NumpadEnter") && len > 0) {
        const t = e.target as HTMLElement;
        if (t.closest('input[type="search"]')) {
          e.preventDefault();
          const idx = Math.min(Math.max(0, highlightRef.current), len - 1);
          const c = fc[idx];
          if (c) {
            router.push(`/chat/${c.id}`);
            onClose();
          }
        }
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, onClose, router, closeSmartSearch]);

  function goOpenChat() {
    const c = flatChats[safeIndex];
    if (!c) return;
    router.push(`/chat/${c.id}`);
    onClose();
  }

  async function confirmDelete(target?: ChatListItem | null) {
    const t = target ?? deleteTarget;
    if (!t) return;
    await fetch(`/api/chats/${t.id}`, { method: "DELETE" });
    window.dispatchEvent(new Event("chats:refresh"));
    setDeleteTarget(null);
    if (selectedChat?.id === t.id) setPreviewMessages([]);
    void loadChats();
    if (pathname === `/chat/${t.id}`) router.push("/chat");
  }

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--overlay)] p-2 backdrop-blur-[2px] [animation:fade-in_150ms_ease-out] sm:p-4"
      role="presentation"
      onClick={() => onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal
        aria-label="Search chats"
        tabIndex={-1}
        className="flex h-[min(840px,92dvh)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--sidebar-border)] bg-[var(--modal-shell)] shadow-2xl outline-none [animation:scale-in_220ms_cubic-bezier(0.16,1,0.3,1)] md:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex min-h-0 w-full shrink-0 basis-[54%] flex-col border-b border-[var(--sidebar-border)] md:w-[min(100%,400px)] md:basis-auto md:border-b-0 md:border-r">
          <div className="flex items-center gap-2 border-b border-[var(--sidebar-border)] px-3 py-2.5">
            <SearchIcon className="h-5 w-5 shrink-0 text-[var(--muted)]" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightIndex(0);
              }}
              placeholder="Search"
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent py-1 text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] outline-none"
            />
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden px-2 py-2">
            <div className="shrink-0">
              <div className="px-1 pb-1 text-[10px] font-semibold uppercase text-[var(--muted)]">
                Actions
              </div>
              <button
                type="button"
                onClick={() => {
                  router.push("/chat");
                  onClose();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center text-[var(--muted)]">
                  <NewChatIcon className="h-5 w-5" />
                </span>
                Start a new conversation
              </button>

            {!smartExpanded ? (
              <button
                type="button"
                onClick={() => void expandSmartSearch()}
                className="mt-0.5 flex min-h-12 w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center text-[var(--muted)]">
                  <SparklesIcon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1 truncate">Smart search</span>
              </button>
            ) : (
              <div className="mt-0.5">
                <div
                  className="flex min-h-12 w-full items-center gap-2 rounded-lg bg-[var(--surface-hover)] px-2 py-2 text-left text-sm text-[var(--foreground)]"
                  role="group"
                  aria-label="Smart search"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center text-[var(--muted)]">
                    {smartWarmup || pullStartBusy ? (
                      <AiStatusRingSpinner className="h-4 w-4 text-[var(--foreground)]" />
                    ) : (
                      <SparklesIcon className="h-5 w-5" />
                    )}
                  </span>

                  <div className="flex h-8 min-w-0 flex-1 items-center">
                    {smartWarmup ? (
                      <span className="w-full truncate">
                        <AiStatusShimmerText>Loading smart search model...</AiStatusShimmerText>
                      </span>
                    ) : pullStartBusy ? (
                      <span className="w-full truncate">
                        <AiStatusShimmerText>Starting model download on the server…</AiStatusShimmerText>
                      </span>
                    ) : smartRanking ? (
                      <span className="w-full truncate">
                        <AiStatusShimmerText>Searching chats…</AiStatusShimmerText>
                      </span>
                    ) : smartPullJob?.status === "pulling" ? (
                      <span className="w-full truncate text-sm text-[var(--muted)]">
                        Downloading model for Smart search — see progress below.
                      </span>
                    ) : (
                      <input
                        ref={smartInputRef}
                        type="text"
                        value={smartQuery}
                        onChange={(e) => setSmartQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === "NumpadEnter") {
                            e.preventDefault();
                            void tryRunSmartSearch();
                          }
                        }}
                        placeholder="Search by meaning…"
                        autoComplete="off"
                        className="h-8 w-full min-w-0 border-0 bg-transparent p-0 text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] outline-none"
                        aria-label="Smart search query"
                      />
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      title="Search"
                      aria-label="Run smart search"
                      disabled={smartSearchModelPending || smartRanking || !smartQuery.trim()}
                      onClick={() => void tryRunSmartSearch()}
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--foreground)] text-[var(--background)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <SearchIcon className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      title="Close smart search"
                      aria-label="Close smart search"
                      onClick={closeSmartSearch}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--background)]/50 hover:text-[var(--foreground)]"
                    >
                      <CloseIcon className="h-[18px] w-[18px]" />
                    </button>
                  </div>
                </div>
                {!smartSearchModelPending ? (
                  <div className="mt-2 px-0.5">
                    <div className="mb-1 flex items-baseline justify-between gap-2">
                      <span
                        id={smartRecencyLabelId}
                        className="text-[11px] font-semibold uppercase text-[var(--muted)]"
                      >
                        Last activity in that chat
                      </span>
                      <span className="text-[10px] font-medium normal-case tracking-normal text-[var(--muted)]/80">
                        Required
                      </span>
                    </div>
                    <SmartRecencyCombobox
                      labelledBy={smartRecencyLabelId}
                      value={smartRecency}
                      onChange={(v) => {
                        setRecencyInvalidFlash(false);
                        setSmartRecency(v);
                      }}
                      disabled={smartRanking}
                      invalidFlash={recencyInvalidFlash}
                    />
                  </div>
                ) : null}

                {smartPullJob && smartPullJob.status === "pulling" && !smartWarmup && !pullStartBusy ? (
                  <div className="mt-2 px-0.5">
                    <InlinePullProgress
                      title={`Search Model (${ollamaModelLabel(smartSearchOllamaModel)})`}
                      job={smartPullJob}
                      onCancel={() => void cancelSmartSearchPull(smartPullJob.id)}
                      cancelling={cancelPullId === smartPullJob.id}
                      showCancel={canCancelPullJob(smartPullJob)}
                    />
                  </div>
                ) : null}

                {smartRanking && batchProgress.length > 0 ? (
                  <div
                    className="mt-2 flex h-2 w-full items-stretch gap-2"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(
                      (batchProgress.reduce((a, b) => a + b, 0) / batchProgress.length) * 100
                    )}
                    aria-label="Smart search batch progress"
                  >
                    {batchProgress.map((pct, bi) => (
                      <div
                        key={bi}
                        className="min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--sidebar-border)]"
                        title={`Batch ${bi + 1} of ${batchProgress.length}`}
                      >
                        <div
                          className="h-full rounded-full bg-[var(--foreground)] transition-all duration-100 ease-linear"
                          style={{ width: `${Math.round(Math.min(1, Math.max(0, pct)) * 100)}%` }}
                        />
                      </div>
                    ))}
                  </div>
                ) : null}

                {smartWarmupError ? (
                  <p className="mt-1 px-1 text-xs text-[var(--error-fg)]">{smartWarmupError}</p>
                ) : null}
                {smartRunError ? (
                  <p className="mt-1 px-1 text-xs text-[var(--error-fg)]">{smartRunError}</p>
                ) : null}
              </div>
            )}
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              {smartExpanded && smartBuckets && smartSearchFallback ? (
                <p className="mx-2 mt-1 shrink-0 px-1 text-[11px] leading-snug text-[var(--muted)]">
                  Part of this search used plain text matching (model error or unclear reply). Results may be a bit broader than usual.
                </p>
              ) : null}
              {smartMeaningAwaitingSearch ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
                  <SparklesIcon className="h-10 w-10 shrink-0 text-[var(--muted)]" aria-hidden />
                  {smartWarmup || pullStartBusy ? (
                    <p className="max-w-[16rem] text-sm leading-relaxed text-[var(--muted)]">
                      Hang tight — the model is loading in the bar above.
                    </p>
                  ) : smartPullJob?.status === "pulling" ? (
                    <p className="max-w-[18rem] text-sm leading-relaxed text-[var(--muted)]">
                      The Smart search model is downloading. You can close this window and return later — progress is
                      shared for everyone on this server.
                    </p>
                  ) : smartRanking ? (
                    <p className="max-w-[16rem] text-sm leading-relaxed text-[var(--muted)]">
                      Searching your chats…
                    </p>
                  ) : (
                    <p className="max-w-[16rem] text-sm leading-relaxed text-[var(--muted)]">
                      Choose how recent the chat was, describe what you remember, then search. Results group into
                      exact, similar, and unrelated.
                    </p>
                  )}
                </div>
              ) : flatChats.length === 0 ? (
                <p className="px-2 py-6 text-center text-xs text-[var(--muted)]">
                  {query.trim() ? "No chats match." : "No chats yet."}
                </p>
              ) : (
                sections.map((section, si) => (
                  <div
                    key={`${section.label}-${si}`}
                    className={section.headerVariant === "smart" ? "mt-3 first:mt-1.5" : "mt-3 first:mt-1"}
                  >
                    {section.headerVariant === "smart" ? (
                      <SmartSearchSectionHeader label={section.label} />
                    ) : (
                      <div className="px-1 pb-1 text-[10px] font-semibold uppercase text-[var(--muted)]">
                        {section.label}
                      </div>
                    )}
                    {section.chats.map((c) => {
                      const globalIndex = indexById.get(c.id) ?? 0;
                      const active = globalIndex === safeIndex;
                      return (
                        <button
                          key={c.id}
                          ref={(el) => {
                            if (el) rowRefs.current.set(c.id, el);
                            else rowRefs.current.delete(c.id);
                          }}
                          type="button"
                          onClick={() => {
                            setHighlightIndex(globalIndex);
                            try {
                              router.prefetch(`/chat/${c.id}`);
                            } catch {
                              /* ignore */
                            }
                          }}
                          onDoubleClick={() => {
                            setHighlightIndex(globalIndex);
                            router.push(`/chat/${c.id}`);
                            onClose();
                          }}
                          className={`mb-0.5 flex w-full items-center gap-2 rounded-lg px-2 text-left text-sm transition ${
                            section.headerVariant === "smart" ? "py-1.5" : "py-2"
                          } ${
                            active
                              ? "bg-[var(--surface-hover)] text-[var(--foreground)] ring-1 ring-[var(--sidebar-border)]"
                              : "text-[var(--muted)] hover:bg-[var(--surface-hover)]/80 hover:text-[var(--foreground)]"
                          }`}
                        >
                          <span className="min-w-0 flex-1 truncate font-medium">{c.title}</span>
                          <span className="shrink-0 text-[11px] text-[var(--muted)]">
                            {paletteListTimestamp(c.updatedAt)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            {selectedChat ? (
              <>
                <h2 className="text-xl font-semibold leading-snug text-[var(--foreground)]">
                  {selectedChat.title}
                </h2>
                {showMeta ? (
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    Model: {selectedChat.model}
                    <span className="mx-1">·</span>
                    Updated {new Date(selectedChat.updatedAt).toLocaleString()}
                  </p>
                ) : null}
                <ChatPreviewTranscript
                  messages={previewMessages}
                  modelName={selectedChat.model}
                  loading={previewLoading}
                />
              </>
            ) : (
              <p className="text-base text-[var(--muted)]">Select a chat to preview.</p>
            )}
          </div>
          {selectedChat ? (
            <div className="flex items-center gap-1 border-t border-[var(--sidebar-border)] px-4 py-3 sm:px-6">
              <button
                type="button"
                title="Delete chat"
                aria-label="Delete chat"
                onClick={() => {
                  if (settingsCtx?.settings?.confirmBeforeDeleteChats === false) {
                    void confirmDelete(selectedChat);
                  } else {
                    setDeleteTarget(selectedChat);
                  }
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--destructive-bg)] hover:text-[var(--error-fg)]"
              >
                <TrashIcon />
              </button>
              <button
                type="button"
                title="Chat details"
                aria-label="Chat details"
                onClick={() => setShowMeta((v) => !v)}
                className={`flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] ${
                  showMeta ? "bg-[var(--surface-hover)] text-[var(--foreground)]" : ""
                }`}
              >
                <InfoCircleIcon />
              </button>
              <div className="flex-1" />
              <button
                type="button"
                onClick={goOpenChat}
                className="rounded-lg bg-[var(--foreground)] px-3 py-1.5 text-sm font-medium text-[var(--background)] hover:bg-[var(--accent-muted)]"
              >
                Open
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <ConfirmModal
        open={!!deleteTarget}
        title="Delete chat"
        message="Delete this chat? This cannot be undone."
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>,
    document.body
  );
}
