"use client";

import { AiStatusShimmerText } from "@/components/AiStatusScan";
import { LazyChatMarkdown } from "@/components/chat/LazyChatMarkdown";
import { DeepResearchPanel, type DeepResearchFindingRow } from "@/components/DeepResearchPanel";
import type { DeepResearchPlanItem } from "@/lib/deep-research-types";
import type {
  ActiveStreamDeepResearchSnapshot,
  ActiveStreamSearchState,
} from "@/lib/active-chat-stream-store";
import { resolvePostSearchThinkingFromSnapshot } from "@/lib/active-chat-stream-store";
import { copyTextToClipboard } from "@/lib/clipboard";
import {
  postSearchThoughtSummaryLabel,
  thoughtSummaryFromMs,
  thoughtSummaryLabel,
} from "@/lib/thought-duration";
import { resolveLiveThinkingSegments } from "@/lib/thinking-segments";
import type { DetailedSearchActivity, DetailedSearchRound } from "@/lib/detailed-web-search";
import { hasSubstantiveAnswerContent } from "@/lib/web-search-tool";

export { resolveLiveThinkingSegments };
import { RegenerateIcon } from "@/components/ui/ComposerIcons";
import { RegenerateMenu, type RegenerateOptions } from "@/components/chat/RegenerateMenu";
import { memo, useRef, type RefObject } from "react";
import { useUserSettingsContext } from "@/contexts/user-settings-context";

export type { RegenerateOptions };
export type RegenerateStyle = RegenerateOptions["style"];

export type ChatMessageRowMessage = {
  id: string;
  role: string;
  content: string;
  thinking?: string | null;
  responseMeta?: string | null;
  createdAt: string;
};

function parseResponseMeta(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw?.trim()) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function assistantModelFromResponseMeta(
  responseMeta: string | null | undefined,
  fallback: string
): string {
  const meta = parseResponseMeta(responseMeta);
  if (!meta) return fallback;
  const name = meta.model;
  if (typeof name === "string" && name.trim()) return name.trim();
  return fallback;
}

function readThinkingBeforeSearch(meta: Record<string, unknown> | null): string | null {
  const v = meta?.thinkingBeforeSearch;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function readThinkingAfterSearch(meta: Record<string, unknown> | null): string | null {
  const v = meta?.thinkingAfterSearch;
  if (typeof v === "string" && v.trim()) return v.trim();
  const ws = meta?.webSearch as Record<string, unknown> | undefined;
  const nested = ws?.postSearchThinking;
  return typeof nested === "string" && nested.trim() ? nested.trim() : null;
}

function parseDetailedRoundsFromMeta(raw: unknown): DetailedSearchRound[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const rounds: DetailedSearchRound[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const round = typeof o.round === "number" ? o.round : 0;
    const queries = Array.isArray(o.queries)
      ? (o.queries as unknown[]).filter((x): x is string => typeof x === "string")
      : [];
    const sources: Array<{ title: string; url: string }> = [];
    if (Array.isArray(o.sources)) {
      for (const s of o.sources) {
        if (!s || typeof s !== "object") continue;
        const src = s as Record<string, unknown>;
        const url = typeof src.url === "string" ? src.url : "";
        const title = typeof src.title === "string" ? src.title : url;
        if (url) sources.push({ title, url });
      }
    }
    const summary = typeof o.summary === "string" ? o.summary : "";
    const decision =
      o.decision === "continue" || o.decision === "sufficient" || o.decision === "max_rounds"
        ? o.decision
        : undefined;
    const nextQueries = Array.isArray(o.nextQueries)
      ? (o.nextQueries as unknown[]).filter((x): x is string => typeof x === "string")
      : undefined;
    if (round > 0) {
      rounds.push({
        round,
        queries,
        sources,
        summary,
        ...(decision ? { decision } : {}),
        ...(nextQueries?.length ? { nextQueries } : {}),
      });
    }
  }
  return rounds.length ? rounds : undefined;
}

function readWebSearchMeta(meta: Record<string, unknown> | null): {
  queries: string[];
  siteCount: number;
  mode?: "normal" | "detailed";
  rounds?: DetailedSearchRound[];
  prelude?: string;
  planThinking?: string;
  error?: string;
} | null {
  if (!meta) return null;
  const ws = meta.webSearch as Record<string, unknown> | undefined;
  if (!ws || typeof ws !== "object") return null;
  const queries = Array.isArray(ws.queries)
    ? (ws.queries as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  const siteCount = typeof ws.siteCount === "number" ? ws.siteCount : 0;
  const mode = ws.mode === "detailed" ? "detailed" : queries.length ? "normal" : undefined;
  const rounds = parseDetailedRoundsFromMeta(ws.rounds);
  const prelude = typeof ws.prelude === "string" && ws.prelude.trim() ? ws.prelude.trim() : undefined;
  const planThinking =
    typeof ws.planThinking === "string" && ws.planThinking.trim()
      ? ws.planThinking.trim()
      : undefined;
  const error = typeof ws.error === "string" ? ws.error : undefined;
  if (!queries.length && !rounds?.length && siteCount === 0 && !error) return null;
  return {
    queries,
    siteCount,
    ...(mode ? { mode } : {}),
    ...(rounds ? { rounds } : {}),
    ...(prelude ? { prelude } : {}),
    ...(planThinking ? { planThinking } : {}),
    ...(error ? { error } : {}),
  };
}

function detailedSearchActivityLabel(activity: DetailedSearchActivity): string {
  switch (activity.phase) {
    case "planning_queries":
      return "Planning search…";
    case "searching":
      return "Searching the web…";
    case "summarizing":
      return "Summarizing findings…";
    case "assessing":
      return "Reviewing results…";
    default:
      return "Researching…";
  }
}

function DetailedSearchRoundsBody({
  rounds,
  siteCount,
  error,
  isComplete,
  activity,
  showSourceLinks = true,
}: {
  rounds: DetailedSearchRound[];
  siteCount?: number;
  error?: string;
  isComplete: boolean;
  activity?: DetailedSearchActivity;
  showSourceLinks?: boolean;
}) {
  return (
    <>
      {rounds.map((r) => (
        <div
          key={r.round}
          className="space-y-1 border-t border-[var(--sidebar-border)] pt-2 first:border-t-0 first:pt-0"
        >
          {r.queries.length ? (
            <ul className="list-inside list-disc space-y-0.5">
              {r.queries.map((q) => (
                <li key={`${r.round}-${q}`}>{q}</li>
              ))}
            </ul>
          ) : null}
          {showSourceLinks && r.sources.length ? (
            <ul className="space-y-0.5">
              {r.sources.map((s) => (
                <li key={s.url}>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--foreground)] underline decoration-[var(--sidebar-border)] underline-offset-2 hover:decoration-[var(--foreground)]"
                  >
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          {r.summary.trim() ? <p className="leading-relaxed">{r.summary}</p> : null}
        </div>
      ))}
      {!isComplete && activity ? (
        <div
          className={`space-y-1${rounds.length ? " border-t border-[var(--sidebar-border)] pt-2" : ""}`}
        >
          <AiStatusShimmerText>{detailedSearchActivityLabel(activity)}</AiStatusShimmerText>
          {activity.plannedQueries?.length ? (
            <ul className="list-inside list-disc space-y-0.5">
              {activity.plannedQueries.map((q) => (
                <li key={`activity-${activity.phase}-${q}`}>{q}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {isComplete && siteCount != null ? (
        <div>
          Searched {siteCount} site{siteCount === 1 ? "" : "s"}
        </div>
      ) : null}
      {error ? <div className="text-[var(--warning-fg)]">Note: {error}</div> : null}
    </>
  );
}

function readStreamInterrupted(meta: Record<string, unknown> | null): boolean {
  return meta?.streamInterrupted === true;
}

function readDeepResearchMeta(meta: Record<string, unknown> | null): {
  phase: string;
  planTitle: string;
  planItems: DeepResearchPlanItem[];
  findings: DeepResearchFindingRow[];
  durationMs: number | null;
} | null {
  if (!meta) return null;
  const dr = meta.deepResearch as Record<string, unknown> | undefined;
  if (!dr || typeof dr !== "object") return null;
  const phase = typeof dr.phase === "string" ? dr.phase : "";
  if (!phase) return null;

  let planItems: DeepResearchPlanItem[] = [];
  if (Array.isArray(dr.items)) {
    for (const x of dr.items) {
      if (!x || typeof x !== "object") continue;
      const o = x as Record<string, unknown>;
      const title = typeof o.title === "string" ? o.title.trim() : "";
      const detail = typeof o.detail === "string" ? o.detail : "";
      if (title) planItems.push({ title, detail });
    }
  }
  if (!planItems.length && Array.isArray(dr.steps)) {
    planItems = (dr.steps as unknown[])
      .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      .map((s) => ({ title: s.trim(), detail: "" }));
  }

  const planTitle =
    typeof dr.planTitle === "string" && dr.planTitle.trim()
      ? dr.planTitle.trim()
      : "Research plan";

  const stepResults = dr.stepResults as unknown[] | undefined;
  const findings: DeepResearchFindingRow[] = [];
  if (Array.isArray(stepResults)) {
    for (const r of stepResults) {
      if (!r || typeof r !== "object") continue;
      const o = r as Record<string, unknown>;
      const title = typeof o.title === "string" ? o.title : "";
      const finding = typeof o.finding === "string" ? o.finding : "";
      const queries = Array.isArray(o.queries)
        ? (o.queries as unknown[]).filter((x): x is string => typeof x === "string")
        : undefined;
      if (title || finding) {
        findings.push({ title, finding, ...(queries?.length ? { queries } : {}) });
      }
    }
  }

  const durRaw = dr.durationMs;
  const durationMs =
    typeof durRaw === "number" && Number.isFinite(durRaw) && durRaw >= 0 ? durRaw : null;

  return { phase, planTitle, planItems, findings, durationMs };
}

function CopyIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
    </svg>
  );
}

function InfoIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
    </svg>
  );
}

function ChevronSm({ className }: { className?: string }) {
  return (
    <svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M6 9l6 6 6-6" strokeLinecap="round" />
    </svg>
  );
}

type ThinkingDetailsBlockProps = {
  text: string;
  isLive: boolean;
  detailsOpen?: boolean;
  onToggle?: (open: boolean) => void;
  frozenMs: number | null;
  answerHasStarted: boolean;
  /** Show a live "Thinking…" row before any reasoning text arrives (post-search phase). */
  pending?: boolean;
  /** Keep the collapsed row visible after search (even if live thinking text was cleared). */
  keepVisible?: boolean;
  persistedLabel?: string;
  preRef?: RefObject<HTMLPreElement | null>;
};

export function ThinkingDetailsBlock({
  text,
  isLive,
  detailsOpen,
  onToggle,
  frozenMs,
  answerHasStarted,
  pending,
  keepVisible,
  persistedLabel,
  preRef,
}: ThinkingDetailsBlockProps) {
  if (!text.trim() && !pending && !keepVisible) return null;
  return (
    <details
      className="group chat-status-block"
      open={isLive ? detailsOpen : undefined}
      onToggle={isLive && onToggle ? (e) => onToggle(e.currentTarget.open) : undefined}
    >
      <summary className="chat-status-summary">
        {isLive ? (
          answerHasStarted ? (
            <span className="text-[var(--muted)]">{thoughtSummaryFromMs(frozenMs ?? 0)}</span>
          ) : (
            <AiStatusShimmerText>Thinking…</AiStatusShimmerText>
          )
        ) : (
          <span className="text-[var(--muted)]">{persistedLabel}</span>
        )}
        <ChevronSm className="shrink-0 text-[var(--muted)] transition group-open:rotate-180" />
      </summary>
      {text.trim() ? (
        <pre
          ref={preRef}
          className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap border-l border-[var(--sidebar-border)] pl-3 font-mono text-xs text-[var(--muted)]"
        >
          {text}
        </pre>
      ) : pending ? (
        <div className="mt-2 border-l border-[var(--sidebar-border)] pl-3 text-xs text-[var(--muted)]">
          <AiStatusShimmerText>Thinking…</AiStatusShimmerText>
        </div>
      ) : null}
    </details>
  );
}

type LiveSearchPanelProps = {
  streamSearch: ActiveStreamSearchState;
  detailsOpen: boolean;
  onToggle: (open: boolean) => void;
  /** Temporary pre-search status; kept visible through search + post-search thinking. */
  statusIntro?: string | null;
  showStatusIntro?: boolean;
};

export function LiveSearchPanel({
  streamSearch,
  detailsOpen,
  onToggle,
  statusIntro,
  showStatusIntro,
}: LiveSearchPanelProps) {
  return (
    <div className="chat-search-flow">
      {showStatusIntro && statusIntro ? (
        <p className="chat-search-status-intro">{statusIntro}</p>
      ) : null}
      <details
        className="group chat-status-block"
        open={detailsOpen}
        onToggle={(e) => onToggle(e.currentTarget.open)}
      >
      <summary
        className={`chat-status-summary${showStatusIntro && statusIntro ? " !mt-0" : ""}`}
      >
        {streamSearch.status === "running" ? (
          <AiStatusShimmerText>Searching the web</AiStatusShimmerText>
        ) : (
          <span className="text-[var(--muted)]">Searched</span>
        )}
        <ChevronSm className="shrink-0 text-[var(--muted)] transition group-open:rotate-180" />
      </summary>
      <div className="mt-2 space-y-1.5 border-l border-[var(--sidebar-border)] pl-3 text-xs text-[var(--muted)]">
        {streamSearch.mode !== "detailed" ? (
          <div className="font-medium text-[var(--foreground)]">Searching the web</div>
        ) : null}
        {streamSearch.mode === "detailed" ? (
          <DetailedSearchRoundsBody
            rounds={streamSearch.rounds ?? []}
            siteCount={streamSearch.status === "complete" ? streamSearch.siteCount : undefined}
            error={streamSearch.status === "complete" ? streamSearch.error : undefined}
            isComplete={streamSearch.status === "complete"}
            activity={streamSearch.status === "running" ? streamSearch.activity : undefined}
          />
        ) : (
          <>
            <div>Searching</div>
            {(streamSearch.status === "running"
              ? streamSearch.queries?.length
              : streamSearch.queries.length) ? (
              <ul className="list-inside list-disc space-y-0.5">
                {(streamSearch.status === "running"
                  ? streamSearch.queries ?? []
                  : streamSearch.queries
                ).map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            ) : streamSearch.status === "complete" ? (
              <div className="italic">(no queries)</div>
            ) : null}
            {streamSearch.status === "complete" ? (
              <>
                <div>
                  Searched {streamSearch.siteCount} site
                  {streamSearch.siteCount === 1 ? "" : "s"}
                </div>
                {streamSearch.error ? (
                  <div className="text-[var(--warning-fg)]">Note: {streamSearch.error}</div>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </div>
    </details>
    </div>
  );
}

export type ChatMessageRowProps = {
  message: ChatMessageRowMessage;
  displayModel: string;
  streaming: boolean;
  isNormalLive: boolean;
  isDrLive: boolean;
  hideAssistantCopyInfo: boolean;
  regenerateMenuId: string | null;
  webSearchEnabled: boolean;
  infoMessageId: string | null;
  /** Precomputed answer body for this row (live stream, frozen bridge, or persisted content). */
  answerContent: string;
  answerStreaming: boolean;
  streamOllamaRestarting: string | null;
  bootingModel: boolean;
  deepResearchExecuteBooting: boolean;
  streamSearch: ActiveStreamSearchState | null;
  streamSearchIntro: string | null;
  streamDeepResearch: ActiveStreamDeepResearchSnapshot | null;
  streamThinking: string;
  streamThinkingBeforeSearch: string | null;
  /** Frozen post-search reasoning; survives when live thinking shrinks at answer start. */
  streamPostSearchThinking: string | null;
  /** Client bridge after stream ends (before/alongside persisted meta). */
  bridgedPostSearchThinking?: string | null;
  bridgedPostSearchThinkingDurationMs?: number | null;
  streamText: string;
  streamThinkingDetailsOpen: boolean;
  streamPostThinkingDetailsOpen: boolean;
  streamSearchDetailsOpen: boolean;
  streamCalibrationMessage: string | null;
  streamPreSearchThinkingFrozenMs: number | null;
  streamPostSearchThinkingFrozenMs: number | null;
  onStreamThinkingDetailsToggle: (open: boolean) => void;
  onStreamPostThinkingDetailsToggle: (open: boolean) => void;
  onStreamSearchDetailsToggle: (open: boolean) => void;
  onRegenerateMenuToggle: (messageId: string) => void;
  onRegenerateMenuClose: () => void;
  onRunRegenerate: (messageId: string, options: RegenerateOptions) => void;
  onInfoToggle: (messageId: string) => void;
  onCopyError: (message: string) => void;
  onDeepResearchStart?: (messageId: string, edited: DeepResearchPlanItem[]) => void;
  streamThinkingPreRef?: RefObject<HTMLPreElement | null>;
};

function ChatMessageRowInner({
  message: m,
  displayModel,
  streaming,
  isNormalLive,
  isDrLive,
  hideAssistantCopyInfo,
  regenerateMenuId,
  webSearchEnabled,
  infoMessageId,
  answerContent,
  answerStreaming,
  streamOllamaRestarting,
  bootingModel,
  deepResearchExecuteBooting,
  streamSearch,
  streamSearchIntro,
  streamDeepResearch,
  streamThinking,
  streamThinkingBeforeSearch,
  streamPostSearchThinking,
  bridgedPostSearchThinking,
  bridgedPostSearchThinkingDurationMs,
  streamText,
  streamThinkingDetailsOpen,
  streamPostThinkingDetailsOpen,
  streamSearchDetailsOpen,
  streamCalibrationMessage,
  streamPreSearchThinkingFrozenMs,
  streamPostSearchThinkingFrozenMs,
  onStreamThinkingDetailsToggle,
  onStreamPostThinkingDetailsToggle,
  onStreamSearchDetailsToggle,
  onRegenerateMenuToggle,
  onRegenerateMenuClose,
  onRunRegenerate,
  onInfoToggle,
  onCopyError,
  onDeepResearchStart,
  streamThinkingPreRef,
}: ChatMessageRowProps) {
  const regenerateButtonRef = useRef<HTMLButtonElement>(null);
  const rowModel = assistantModelFromResponseMeta(m.responseMeta, displayModel);
  const rowMeta = parseResponseMeta(m.responseMeta);
  const streamInterrupted = readStreamInterrupted(rowMeta);
  const wsMeta = readWebSearchMeta(rowMeta);
  const originalWebSearchMode =
    wsMeta?.mode === "detailed" ? "detailed" : wsMeta ? "normal" : null;
  const persistedThinking = !isNormalLive ? (m.thinking?.trim() ?? "") : "";
  const thinkingBeforeSnap = isNormalLive
    ? streamThinkingBeforeSearch
    : readThinkingBeforeSearch(rowMeta);
  const persistedPostSearchThinking = readThinkingAfterSearch(rowMeta);
  const completedWebSearch = Boolean(
    !isNormalLive &&
      (wsMeta ||
        persistedPostSearchThinking ||
        thinkingBeforeSnap ||
        bridgedPostSearchThinking?.trim())
  );
  const hasSearchFlow = Boolean(
    (isNormalLive && (streamSearch || streamSearchIntro)) || completedWebSearch
  );
  const fullThinkingText = isNormalLive ? streamThinking : persistedThinking;
  const { pre: preSearchThinking, post: derivedPostSearchThinking } = hasSearchFlow
    ? resolveLiveThinkingSegments(fullThinkingText, thinkingBeforeSnap, true)
    : { pre: fullThinkingText.trim(), post: "" };
  const introOrSearchStarted = Boolean(streamSearchIntro || streamSearch);
  const answerBodyAfterIntro = (() => {
    let body = answerContent.trim();
    if (isNormalLive && streamSearchIntro && body.startsWith(streamSearchIntro)) {
      body = body.slice(streamSearchIntro.length).trimStart();
    }
    return body;
  })();
  const postSearchThinking = isNormalLive
    ? resolvePostSearchThinkingFromSnapshot({
        streamThinking,
        streamThinkingBeforeSearch,
        streamPostSearchThinking,
        streamSearch,
        streamSearchIntro,
        streamText,
      })
    : (
        bridgedPostSearchThinking?.trim() ||
        persistedPostSearchThinking ||
        derivedPostSearchThinking.trim()
      );
  const postSearchPhaseActive = Boolean(
    isNormalLive && streamSearch && streamSearch.status !== "running"
  );
  const showPostSearchThinking = Boolean(
    hasSearchFlow &&
      (isNormalLive
        ? postSearchPhaseActive &&
          (postSearchThinking.trim() || !hasSubstantiveAnswerContent(answerBodyAfterIntro))
        : completedWebSearch)
  );
  const showLiveStatusIntro = Boolean(
    isNormalLive &&
      streamSearchIntro &&
      (streamSearch?.status === "running" ||
        !hasSubstantiveAnswerContent(answerBodyAfterIntro))
  );
  const settingsCtx = useUserSettingsContext();
  const showSourceLinks = settingsCtx?.settings?.showSourceLinks !== false;

  return (
    <div data-chat-measure-block="" className="chat-message-enter">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="chat-assistant-model-name">{rowModel}</span>
          {rowMeta?.memoriesUsed === true ? (
            <span className="rounded-full bg-[var(--control-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--muted)]">
              Used saved memory
            </span>
          ) : null}
        </div>
        {streamInterrupted ? (
          <p className="mt-2 text-xs text-[var(--warning-fg)]">
            Generation was interrupted before completion (connection lost or server restarted).
            {rowMeta && typeof rowMeta.streamError === "string" && rowMeta.streamError.trim()
              ? ` ${rowMeta.streamError.trim()}`
              : ""}
          </p>
        ) : null}
        {(() => {
          const ws = readWebSearchMeta(rowMeta);
          const planThinking = !isNormalLive ? ws?.planThinking ?? null : null;
          if (!planThinking) return null;
          return (
            <details className="group chat-status-block">
              <summary className="chat-status-summary">
                <span className="text-[var(--muted)]">Thought for less than a second</span>
                <ChevronSm className="shrink-0 text-[var(--muted)] transition group-open:rotate-180" />
              </summary>
              <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap border-l border-[var(--sidebar-border)] pl-3 font-mono text-xs text-[var(--muted)]">
                {planThinking}
              </pre>
            </details>
          );
        })()}
        {(() => {
          const ws = readWebSearchMeta(rowMeta);
          const prelude = !isNormalLive ? ws?.prelude ?? null : null;
          if (!prelude) return null;
          return (
            <div className="chat-assistant-content">
              <p className="text-[var(--foreground)]">{prelude}</p>
            </div>
          );
        })()}
        {isNormalLive && streamOllamaRestarting ? (
          <p className="chat-status-line">
            <AiStatusShimmerText>{streamOllamaRestarting}</AiStatusShimmerText>
          </p>
        ) : null}
        {isNormalLive &&
        !streamOllamaRestarting &&
        bootingModel &&
        !deepResearchExecuteBooting &&
        !streamSearch &&
        !streamDeepResearch &&
        !streamThinking.trim() &&
        !streamText.trim() ? (
          streamCalibrationMessage ? (
            <details className="group chat-status-block">
              <summary className="chat-status-summary !mt-0">
                <AiStatusShimmerText>Calibrating model...</AiStatusShimmerText>
                <ChevronSm className="shrink-0 text-[var(--muted)] transition group-open:rotate-180" />
              </summary>
              <div className="mt-2 max-w-md space-y-2 border-l border-[var(--sidebar-border)] pl-3 text-xs leading-relaxed text-[var(--muted)]">
                <p className="text-[var(--foreground)]">
                  The system checks how much memory this model needs so it can set a safe context
                  size, this should only take a moment.
                </p>
                <p>
                  This step runs <strong className="font-medium text-[var(--foreground)]">once per model</strong> on this
                  system. After that, normal replies start right away.
                </p>
              </div>
            </details>
          ) : (
            <p className="chat-status-line">
              <AiStatusShimmerText>Starting model…</AiStatusShimmerText>
            </p>
          )
        ) : null}
        {isNormalLive ? (
          hasSearchFlow ? (
            <ThinkingDetailsBlock
              text={preSearchThinking}
              isLive
              detailsOpen={streamThinkingDetailsOpen}
              onToggle={onStreamThinkingDetailsToggle}
              frozenMs={streamPreSearchThinkingFrozenMs}
              answerHasStarted={introOrSearchStarted}
              preRef={streamThinkingPreRef}
            />
          ) : (
            <ThinkingDetailsBlock
              text={preSearchThinking}
              isLive
              detailsOpen={streamThinkingDetailsOpen}
              onToggle={onStreamThinkingDetailsToggle}
              frozenMs={streamPreSearchThinkingFrozenMs}
              answerHasStarted={Boolean(streamText.trim())}
              preRef={streamThinkingPreRef}
            />
          )
        ) : hasSearchFlow ? (
          preSearchThinking ? (
            <ThinkingDetailsBlock
              text={preSearchThinking}
              isLive={false}
              frozenMs={null}
              answerHasStarted
              persistedLabel={thoughtSummaryLabel(rowMeta)}
            />
          ) : null
        ) : persistedThinking ? (
          <ThinkingDetailsBlock
            text={persistedThinking}
            isLive={false}
            frozenMs={null}
            answerHasStarted
            persistedLabel={thoughtSummaryLabel(rowMeta)}
          />
        ) : null}
        {isNormalLive && streamSearch ? (
          <LiveSearchPanel
            streamSearch={streamSearch}
            detailsOpen={streamSearchDetailsOpen}
            onToggle={onStreamSearchDetailsToggle}
            statusIntro={streamSearchIntro}
            showStatusIntro={showLiveStatusIntro}
          />
        ) : null}
        {(() => {
          const ws = readWebSearchMeta(parseResponseMeta(m.responseMeta));
          if (isNormalLive && streamSearch) return null;
          if (!ws) return null;
          return (
            <details className="group chat-status-block">
              <summary className="chat-status-summary !mt-0">
                <span className="text-[var(--muted)]">Searched</span>
                <ChevronSm className="shrink-0 transition group-open:rotate-180" />
              </summary>
              <div className="mt-2 space-y-1.5 border-l border-[var(--sidebar-border)] pl-3 text-xs text-[var(--muted)]">
                {ws.mode !== "detailed" ? (
                  <div className="font-medium text-[var(--foreground)]">Searching the web</div>
                ) : null}
                {ws.mode === "detailed" && ws.rounds?.length ? (
                  <DetailedSearchRoundsBody
                    rounds={ws.rounds}
                    siteCount={ws.siteCount}
                    error={ws.error}
                    isComplete
                    activity={undefined}
                    showSourceLinks={showSourceLinks}
                  />
                ) : (
                  <>
                    <div>Searching</div>
                    {ws.queries.length ? (
                      <ul className="list-inside list-disc space-y-0.5">
                        {ws.queries.map((q) => (
                          <li key={q}>{q}</li>
                        ))}
                      </ul>
                    ) : (
                      <div className="italic">(no queries recorded)</div>
                    )}
                    <div>
                      Searched {ws.siteCount} site{ws.siteCount === 1 ? "" : "s"}
                    </div>
                    {ws.error ? (
                      <div className="text-[var(--warning-fg)]">Note: {ws.error}</div>
                    ) : null}
                  </>
                )}
              </div>
            </details>
          );
        })()}
        {(() => {
          const dr = readDeepResearchMeta(parseResponseMeta(m.responseMeta));
          if (!dr) return null;
          const live = isDrLive ? streamDeepResearch : null;
          return (
            <DeepResearchPanel
              persistPhase={dr.phase}
              planTitle={dr.planTitle}
              persistDurationMs={dr.durationMs}
              persistPlanItems={dr.planItems}
              persistFindings={dr.findings}
              live={live}
              allowEditPlan={dr.phase === "awaiting_start"}
              startDisabled={streaming && isDrLive}
              modelRefreshing={
                streaming && isDrLive && bootingModel && streamDeepResearch === null
              }
              onStartResearch={
                dr.phase === "awaiting_start" && onDeepResearchStart
                  ? (edited) => onDeepResearchStart(m.id, edited)
                  : undefined
              }
            />
          );
        })()}
        {showPostSearchThinking ? (
          <ThinkingDetailsBlock
            text={postSearchThinking}
            isLive={isNormalLive}
            keepVisible={postSearchPhaseActive || completedWebSearch}
            detailsOpen={isNormalLive ? streamPostThinkingDetailsOpen : undefined}
            onToggle={isNormalLive ? onStreamPostThinkingDetailsToggle : undefined}
            frozenMs={isNormalLive ? streamPostSearchThinkingFrozenMs : null}
            answerHasStarted={
              isNormalLive ? hasSubstantiveAnswerContent(answerBodyAfterIntro) : true
            }
            pending={
              isNormalLive &&
              !postSearchThinking &&
              !hasSubstantiveAnswerContent(answerBodyAfterIntro)
            }
            persistedLabel={postSearchThoughtSummaryLabel(
              rowMeta,
              bridgedPostSearchThinkingDurationMs
            )}
          />
        ) : null}
        {answerBodyAfterIntro ? (
          <div className="chat-assistant-content">
            <LazyChatMarkdown content={answerBodyAfterIntro} streaming={answerStreaming} />
          </div>
        ) : null}
        <div className="relative mt-3 flex flex-wrap items-center gap-1">
          {!streaming && !m.id.startsWith("temp-") ? (
            <div className="relative [animation:slide-up_250ms_cubic-bezier(0.16,1,0.3,1)]">
              <button
                ref={regenerateButtonRef}
                type="button"
                title="Regenerate"
                aria-expanded={regenerateMenuId === m.id}
                aria-haspopup="menu"
                onClick={(e) => {
                  e.stopPropagation();
                  onRegenerateMenuToggle(m.id);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--foreground)]"
              >
                <RegenerateIcon className="h-[18px] w-[18px]" />
              </button>
              <RegenerateMenu
                open={regenerateMenuId === m.id}
                anchorRef={regenerateButtonRef}
                modelLabel={rowModel}
                webSearchEnabled={webSearchEnabled}
                originalWebSearchMode={originalWebSearchMode}
                onClose={onRegenerateMenuClose}
                onSelect={(options) => onRunRegenerate(m.id, options)}
              />
            </div>
          ) : null}
          {!hideAssistantCopyInfo ? (
            <div className="flex items-center [animation:slide-up_250ms_cubic-bezier(0.16,1,0.3,1)]">
              <button
                type="button"
                title="Copy"
                onClick={() =>
                  void copyTextToClipboard(m.content).catch(() =>
                    onCopyError("Could not copy to clipboard.")
                  )
                }
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--foreground)]"
              >
                <CopyIcon className="h-[18px] w-[18px]" />
              </button>
              <button
                type="button"
                title="Response info"
                onClick={() => onInfoToggle(m.id)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--foreground)]"
              >
                <InfoIcon className="h-[18px] w-[18px]" />
              </button>
            </div>
          ) : null}
        </div>
        {infoMessageId === m.id ? (
          (() => {
            const meta = parseResponseMeta(m.responseMeta);
            return meta ? (
              <div className="mt-2 max-w-md rounded-xl border border-[var(--sidebar-border)] bg-[var(--inset)] px-3 py-2 text-xs text-[var(--muted)]">
                <div className="font-medium text-[var(--foreground)]">Response info</div>
                <dl className="mt-2 space-y-1.5">
                  {typeof meta.promptEvalCount === "number" ? (
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
                      <dt className="shrink-0 text-[var(--muted)]">Input tokens</dt>
                      <dd className="tabular-nums text-[var(--foreground)]">{meta.promptEvalCount}</dd>
                    </div>
                  ) : null}
                  {typeof meta.evalCount === "number" ? (
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
                      <dt className="shrink-0 text-[var(--muted)]">Output tokens</dt>
                      <dd className="tabular-nums text-[var(--foreground)]">{meta.evalCount}</dd>
                    </div>
                  ) : null}
                  {typeof meta.tokensPerSec === "number" ? (
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
                      <dt className="shrink-0 text-[var(--muted)]">Tokens / sec</dt>
                      <dd className="tabular-nums text-[var(--foreground)]">
                        {meta.tokensPerSec.toFixed(1)}
                      </dd>
                    </div>
                  ) : null}
                  {typeof meta.evalDurationNs === "number" ? (
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
                      <dt className="shrink-0 text-[var(--muted)]">Generation time</dt>
                      <dd className="tabular-nums text-[var(--foreground)]">
                        {(meta.evalDurationNs / 1e9).toFixed(2)}s
                      </dd>
                    </div>
                  ) : null}
                  {typeof meta.totalDurationNs === "number" ? (
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
                      <dt className="shrink-0 text-[var(--muted)]">Total time</dt>
                      <dd className="tabular-nums text-[var(--foreground)]">
                        {(meta.totalDurationNs / 1e9).toFixed(2)}s
                      </dd>
                    </div>
                  ) : null}
                  {typeof meta.model === "string" ? (
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
                      <dt className="shrink-0 text-[var(--muted)]">Model</dt>
                      <dd className="min-w-0 break-all text-[var(--foreground)]">{meta.model}</dd>
                    </div>
                  ) : null}
                </dl>
              </div>
            ) : (
              <p className="mt-2 text-xs text-[var(--muted)]">No stats stored for this message.</p>
            );
          })()
        ) : null}
      </div>
    </div>
  );
}

function propsAreEqual(prev: ChatMessageRowProps, next: ChatMessageRowProps): boolean {
  const prevLive = prev.isNormalLive || prev.isDrLive;
  const nextLive = next.isNormalLive || next.isDrLive;
  if (prevLive || nextLive) return false;
  if (prev.regenerateMenuId !== next.regenerateMenuId) return false;
  if (prev.infoMessageId !== next.infoMessageId) return false;
  return (
    prev.message === next.message &&
    prev.displayModel === next.displayModel &&
    prev.streaming === next.streaming &&
    prev.hideAssistantCopyInfo === next.hideAssistantCopyInfo &&
    prev.webSearchEnabled === next.webSearchEnabled &&
    prev.answerContent === next.answerContent &&
    prev.answerStreaming === next.answerStreaming &&
    prev.bridgedPostSearchThinking === next.bridgedPostSearchThinking &&
    prev.bridgedPostSearchThinkingDurationMs === next.bridgedPostSearchThinkingDurationMs
  );
}

export const ChatMessageRow = memo(ChatMessageRowInner, propsAreEqual);
