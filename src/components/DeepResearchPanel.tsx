"use client";

import { AiStatusShimmerText } from "@/components/AiStatusScan";
import { useEffect, useState, type ReactNode } from "react";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import type { ActiveStreamDeepResearchSnapshot } from "@/lib/active-chat-stream-store";
import type { DeepResearchPlanItem } from "@/lib/deep-research-types";

/** Duration phrase inside `Research (…)` on the collapsed completed summary. */
function researchDurationPhrase(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "completed";
  if (ms < 1000) return "less than a second";
  const totalSec = Math.round(ms / 1000);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  if (h > 0) {
    const hp = `${h} ${h === 1 ? "hour" : "hours"}`;
    if (m === 0 && s === 0) return hp;
    if (m === 0) return `${hp} and ${s} ${s === 1 ? "second" : "seconds"}`;
    if (s === 0) return `${hp} and ${m} ${m === 1 ? "minute" : "minutes"}`;
    return `${hp}, ${m} ${m === 1 ? "minute" : "minutes"}, and ${s} ${
      s === 1 ? "second" : "seconds"
    }`;
  }
  if (m > 0) {
    if (s === 0) return `${m} ${m === 1 ? "minute" : "minutes"}`;
    return `${m} ${m === 1 ? "minute" : "minutes"} and ${s} ${s === 1 ? "second" : "seconds"}`;
  }
  return `${s} ${s === 1 ? "second" : "seconds"}`;
}

/** Spinner + label for active step / synthesis status (neutral; composer chip stays purple). */
function DeepResearchBusyRow({
  className = "",
  textClassName = "",
  children,
}: {
  className?: string;
  textClassName?: string;
  children: ReactNode;
}) {
  return (
    <div className={`chat-status-line !mt-1 ${className}`}>
      <AiStatusShimmerText className={textClassName}>{children}</AiStatusShimmerText>
    </div>
  );
}

/** Section title inside the completed research panel (Plan / Findings). */
function ResearchedSectionHeading({ children }: { children: ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-2 border-l-[3px] border-[var(--foreground)]/25 pl-3">
      <span className="text-sm font-bold uppercase text-[var(--foreground)]">
        {children}
      </span>
    </div>
  );
}

/** Renders step finding text with headings/lists (matches structured progress view). */
function FindingMarkdown({ content }: { content: string }) {
  return (
    <ChatMarkdown
      content={content}
      className="[&_h1]:!mb-2 [&_h1]:!mt-3 [&_h1]:!text-sm [&_h2]:!mb-1.5 [&_h2]:!mt-2.5 [&_h2]:!text-sm [&_h3]:!mb-1 [&_h3]:!mt-2 [&_h3]:!text-xs [&_h4]:!text-xs [&_li]:!text-xs [&_li]:leading-relaxed [&_ol]:!my-1 [&_p]:!mb-2 [&_p]:!text-xs [&_p]:leading-relaxed [&_ul]:!my-1"
    />
  );
}

export type DeepResearchFindingRow = {
  title: string;
  finding: string;
  queries?: string[];
};

type Props = {
  /** Ephemeral bottom-row stream while the plan SSE is open (actions allowed once `awaiting_start` + id). */
  streamOnly?: boolean;
  persistPhase: string;
  planTitle: string;
  /** Wall-clock ms for the execute phase (search + synthesis); shown on completed summary bar. */
  persistDurationMs?: number | null;
  persistPlanItems: DeepResearchPlanItem[];
  persistFindings: DeepResearchFindingRow[];
  live: ActiveStreamDeepResearchSnapshot | null;
  allowEditPlan: boolean;
  startDisabled?: boolean;
  onStartResearch?: (items: DeepResearchPlanItem[]) => void | Promise<void>;
  /** Ollama is loading the model before research execute SSE events arrive (inline plan row). */
  modelRefreshing?: boolean;
};

/** Small chevron — fixed 14×14px so flex layout cannot stretch it. */
function ResearchedChevron() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0 text-[var(--foreground)] transition-transform group-open/researched:rotate-180"
      width="14"
      height="14"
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

export function DeepResearchPanel({
  streamOnly = false,
  persistPhase,
  planTitle,
  persistDurationMs = null,
  persistPlanItems,
  persistFindings,
  live,
  allowEditPlan,
  startDisabled,
  onStartResearch,
  modelRefreshing = false,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draftItems, setDraftItems] = useState<DeepResearchPlanItem[]>(persistPlanItems);

  useEffect(() => {
    if (!editing) setDraftItems(persistPlanItems);
  }, [persistPlanItems, editing]);

  const uiPhase = live?.uiPhase ?? null;
  const planItems =
    live?.planItems?.length &&
    (uiPhase === "executing" || uiPhase === "synthesizing" || uiPhase === "complete")
      ? live.planItems
      : live?.planItems?.length &&
          (uiPhase === "plan_ready" ||
            uiPhase === "awaiting_start" ||
            uiPhase === "generating_plan")
        ? live.planItems
        : persistPlanItems;

  const displayTitle =
    (live?.planTitle?.trim() ? live.planTitle.trim() : null) ??
    (planTitle.trim() || "Research plan");

  const liveFindingsByStep = live?.findingsByStep;

  const showPlanning =
    (persistPhase === "awaiting_start" && !live) ||
    uiPhase === "generating_plan" ||
    uiPhase === "plan_ready" ||
    uiPhase === "awaiting_start";

  const showExecuting =
    uiPhase === "executing" ||
    uiPhase === "synthesizing" ||
    uiPhase === "complete" ||
    (persistPhase === "in_progress" && !live);

  const isComplete = !streamOnly && persistPhase === "complete" && !live;

  const completeDurationMs =
    typeof persistDurationMs === "number" && persistDurationMs >= 0 ? persistDurationMs : null;

  if (isComplete) {
    return (
      <details className="group/researched mt-3 overflow-hidden rounded-lg border border-[var(--sidebar-border)] bg-[var(--popover)]">
        <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-[var(--popover-hover)] [&::-webkit-details-marker]:hidden marker:content-none">
          <div className="flex min-w-0 flex-1 items-start gap-1.5">
            {completeDurationMs != null ? (
              <span
                className="min-w-0 flex-1 break-words pt-0.5 text-sm line-clamp-2 group-open/researched:line-clamp-none"
                title={displayTitle}
              >
                <span className="text-[var(--foreground)]">Research</span>
                <span className="text-[var(--muted)]">
                  {" "}
                  ({researchDurationPhrase(completeDurationMs)})
                </span>
              </span>
            ) : (
              <>
                <span className="shrink-0 pt-0.5 text-base font-medium text-[var(--foreground)]">
                  Research:
                </span>
                <span
                  className="min-w-0 flex-1 break-words pt-0.5 text-base font-medium text-[var(--foreground)] line-clamp-1 group-open/researched:line-clamp-none"
                  title={displayTitle}
                >
                  {displayTitle}
                </span>
              </>
            )}
          </div>
          <div className="mt-0.5 shrink-0">
            <ResearchedChevron />
          </div>
        </summary>
        <div className="space-y-3 border-t border-[var(--sidebar-border)] px-3 py-3 text-xs">
          {completeDurationMs != null && displayTitle ? (
            <div className="text-base font-semibold leading-snug text-[var(--foreground)]">
              {displayTitle}
            </div>
          ) : null}
          <div>
            <ResearchedSectionHeading>Plan</ResearchedSectionHeading>
            <ul className="space-y-2">
              {persistPlanItems.map((item, i) => (
                <li
                  key={i}
                  className="rounded-md border border-[var(--sidebar-border)] bg-[var(--panel)] px-2 py-1.5"
                >
                  <div className="font-medium text-[var(--foreground)]">{item.title}</div>
                  {item.detail.trim() ? (
                    <div className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--muted)]">
                      {item.detail}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
          {persistFindings.length ? (
            <div className="border-t border-[var(--sidebar-border)] pt-4">
              <ResearchedSectionHeading>Findings</ResearchedSectionHeading>
              <ul className="space-y-2">
                {persistFindings.map((f, i) => (
                  <li
                    key={i}
                    className="rounded-md border border-[var(--sidebar-border)] bg-[var(--panel)] px-2 py-1.5"
                  >
                    <div className="font-medium text-[var(--foreground)]">{f.title}</div>
                    {f.queries?.length ? (
                      <>
                        <div className="mt-1 text-[11px] font-medium text-[var(--muted)]">Searches</div>
                        <ul className="mt-0.5 list-inside list-disc pl-0.5 text-[11px] text-[var(--muted)]">
                          {f.queries.map((q) => (
                            <li key={`${i}-${q}`} className="pl-0.5">
                              {q}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                    <div className="mt-1.5 min-w-0 text-[var(--muted)]">
                      <FindingMarkdown content={f.finding} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </details>
    );
  }

  return (
    <div className="mt-3 overflow-hidden rounded-lg border border-[var(--sidebar-border)] bg-[var(--popover)]">
      <div className="border-b border-[var(--sidebar-border)] px-3 py-2.5">
        <div className="text-sm font-semibold text-[var(--foreground)]">
          {displayTitle || "Research"}
        </div>
        {!streamOnly && !modelRefreshing ? (
          <p className="mt-1 text-xs text-[var(--muted)]">
            Review the plan below, edit if needed, then start when you&apos;re ready.
          </p>
        ) : null}
      </div>
      <div className="space-y-3 px-3 py-3 text-sm">
        {uiPhase === "generating_plan" ? (
          <p className="chat-status-line !mt-0">
            <AiStatusShimmerText>Building your research plan…</AiStatusShimmerText>
          </p>
        ) : null}

        {showPlanning && uiPhase !== "generating_plan" ? (
          <>
            <ul className="relative ml-2.5 space-y-0 border-l border-[var(--sidebar-border)] pl-4 sm:ml-3">
              {editing
                ? draftItems.map((item, i) => (
                    <li key={i} className="pb-3 pt-0 first:pt-0">
                      <input
                        value={item.title}
                        onChange={(e) => {
                          const next = [...draftItems];
                          next[i] = { ...next[i]!, title: e.target.value };
                          setDraftItems(next);
                        }}
                        className="mb-1 w-full rounded border border-[var(--sidebar-border)] bg-[var(--inset)] px-2 py-1 text-xs font-medium text-[var(--foreground)] outline-none focus:border-[var(--foreground)]/30"
                        placeholder="Step title"
                      />
                      <textarea
                        value={item.detail}
                        onChange={(e) => {
                          const next = [...draftItems];
                          next[i] = { ...next[i]!, detail: e.target.value };
                          setDraftItems(next);
                        }}
                        rows={4}
                        className="w-full resize-y rounded border border-[var(--sidebar-border)] bg-[var(--inset)] px-2 py-1.5 text-xs text-[var(--foreground)] outline-none focus:border-[var(--foreground)]/30"
                        placeholder="What this step will cover…"
                      />
                    </li>
                  ))
                : planItems.map((item, i) => (
                    <li key={i} className="relative pb-4 last:pb-0">
                      <div className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-[var(--foreground)]/80" />
                      <div className="text-sm font-medium text-[var(--foreground)]">{item.title}</div>
                      {item.detail.trim() ? (
                        <div className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-[var(--muted)]">
                          {item.detail}
                        </div>
                      ) : null}
                    </li>
                  ))}
            </ul>
            {modelRefreshing || (allowEditPlan && onStartResearch) ? (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <div className="flex min-w-0 flex-1 items-center justify-start pl-1">
                  {modelRefreshing ? (
                    <span className="chat-status-line !mt-0">
                      <AiStatusShimmerText>Refreshing model…</AiStatusShimmerText>
                    </span>
                  ) : null}
                </div>
                {allowEditPlan && onStartResearch ? (
                  <div className="flex shrink-0 flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing((e) => !e)}
                      className="rounded-full border border-[var(--sidebar-border)] px-3 py-1.5 text-xs text-[var(--foreground)] hover:bg-[var(--popover-hover)]"
                    >
                      {editing ? "Done editing" : "Edit plan"}
                    </button>
                    <button
                      type="button"
                      disabled={
                        startDisabled || !draftItems.some((x) => x.title.trim())
                      }
                      onClick={() =>
                        void onStartResearch(
                          draftItems
                            .map((x) => ({
                              title: x.title.trim(),
                              detail: x.detail.trim(),
                            }))
                            .filter((x) => x.title)
                        )
                      }
                      className="rounded-full bg-[var(--foreground)] px-3 py-1.5 text-xs font-medium text-[var(--background)] hover:bg-[var(--accent-muted)] disabled:opacity-40"
                    >
                      Start research
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}

        {showExecuting ? (
          <>
            <div className="text-xs font-medium text-[var(--muted)]">Progress</div>
            <ul className="space-y-2 text-xs">
              {planItems.map((item, i) => {
                const st = live?.stepActivityStatus ?? null;
                const isActive =
                  live?.activeStepIndex === i &&
                  (st === "thinking" ||
                    st === "searching" ||
                    st === "reviewing" ||
                    st === "summarizing");

                const findingFromLive = liveFindingsByStep?.[i]?.finding?.trim() ?? "";
                const findingFromPersist = persistFindings[i]?.finding?.trim() ?? "";
                const doneFinding = findingFromLive || findingFromPersist;

                const busyOnThisStep =
                  live?.activeStepIndex === i &&
                  (st === "thinking" ||
                    st === "searching" ||
                    st === "reviewing" ||
                    st === "summarizing");
                const showFinding = Boolean(doneFinding) && !busyOnThisStep;

                return (
                  <li
                    key={i}
                    className={`rounded-md border px-2 py-1.5 ${
                      isActive
                        ? "border-[var(--foreground)]/30 bg-[var(--foreground)]/[0.06]"
                        : "border-[var(--sidebar-border)] bg-[var(--panel)]"
                    }`}
                  >
                    <div className="font-medium text-[var(--foreground)]">{item.title}</div>
                    {isActive && st === "thinking" ? (
                      <DeepResearchBusyRow>Thinking…</DeepResearchBusyRow>
                    ) : null}
                    {isActive && st === "searching" ? (
                      <DeepResearchBusyRow textClassName="font-medium">Searching:</DeepResearchBusyRow>
                    ) : null}
                    {isActive && st === "reviewing" ? (
                      <DeepResearchBusyRow>Reviewing results…</DeepResearchBusyRow>
                    ) : null}
                    {isActive && st === "summarizing" ? (
                      <DeepResearchBusyRow>Summarizing step…</DeepResearchBusyRow>
                    ) : null}
                    {live?.activeStepIndex === i &&
                    st === "searching" &&
                    live.activeQueries?.length ? (
                      <ul className="mt-1 list-inside list-disc pl-0.5 text-[var(--muted)]">
                        {live.activeQueries.map((q) => (
                          <li key={q} className="pl-0.5">
                            {q}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {showFinding ? (
                      <div className="mt-1 min-w-0 text-[var(--muted)]">
                        <FindingMarkdown content={doneFinding} />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {uiPhase === "synthesizing" ? (
              <DeepResearchBusyRow className="!mt-2 text-xs">
                Writing the final answer…
              </DeepResearchBusyRow>
            ) : null}
            {uiPhase === "complete" ? (
              <p className="text-xs text-[var(--muted)]">Research finished — answer appears below.</p>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
