import type { ActiveStreamDeepResearchSnapshot } from "@/lib/active-chat-stream-store";
import type { ChatSseDeepResearchPayload } from "@/lib/chat-sse";
import type { DeepResearchPlanItem } from "@/lib/deep-research-types";

function parsePlanItemsFromUnknown(raw: unknown): DeepResearchPlanItem[] {
  if (!Array.isArray(raw)) return [];
  const out: DeepResearchPlanItem[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const title = typeof o.title === "string" ? o.title.trim() : "";
    const detail = typeof o.detail === "string" ? o.detail : "";
    if (title) out.push({ title, detail });
  }
  return out;
}

/** Validate wire `live_snapshot.snapshot` into client DR state. */
export function normalizeLiveDrSnapshot(raw: unknown): ActiveStreamDeepResearchSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const uiPhase = typeof o.uiPhase === "string" ? o.uiPhase : "executing";
  const planTitle =
    typeof o.planTitle === "string" && o.planTitle.trim() ? o.planTitle.trim() : null;
  const planItems = parsePlanItemsFromUnknown(o.planItems);
  const activeStepIndex =
    typeof o.activeStepIndex === "number" && Number.isFinite(o.activeStepIndex)
      ? o.activeStepIndex
      : null;
  const activeStepTitle =
    typeof o.activeStepTitle === "string" ? o.activeStepTitle : null;
  let activeQueries: string[] | null = null;
  if (Array.isArray(o.activeQueries)) {
    const aq = o.activeQueries.filter((x): x is string => typeof x === "string");
    activeQueries = aq.length ? aq : null;
  }
  const stepActivityStatus =
    typeof o.stepActivityStatus === "string" ? o.stepActivityStatus : null;
  const findingsByStep: ActiveStreamDeepResearchSnapshot["findingsByStep"] = [];
  if (Array.isArray(o.findingsByStep)) {
    for (const row of o.findingsByStep) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const title = typeof r.title === "string" ? r.title : "";
      const finding = typeof r.finding === "string" ? r.finding : "";
      const queries = Array.isArray(r.queries)
        ? r.queries.filter((x): x is string => typeof x === "string")
        : undefined;
      findingsByStep.push({ title, finding, ...(queries?.length ? { queries } : {}) });
    }
  }
  const durationMs =
    typeof o.durationMs === "number" && Number.isFinite(o.durationMs) && o.durationMs >= 0
      ? o.durationMs
      : null;
  const assistantMessageId =
    typeof o.assistantMessageId === "string" && o.assistantMessageId.trim()
      ? o.assistantMessageId.trim()
      : null;
  return {
    uiPhase,
    planTitle,
    planItems,
    activeStepIndex,
    activeStepTitle,
    activeQueries,
    stepActivityStatus,
    findingsByStep,
    durationMs,
    assistantMessageId,
  };
}

function planItemTitleAt(items: DeepResearchPlanItem[], index: number): string | null {
  const it = items[index];
  return it?.title?.trim() ? it.title.trim() : null;
}

export function mergeDeepResearchSseIntoState(
  prev: ActiveStreamDeepResearchSnapshot | null,
  p: ChatSseDeepResearchPayload
): ActiveStreamDeepResearchSnapshot {
  if (p.phase === "live_snapshot") {
    const n = p.snapshot != null ? normalizeLiveDrSnapshot(p.snapshot) : null;
    if (n) return n;
    return (
      prev ?? {
        uiPhase: "generating_plan",
        planTitle: null,
        planItems: [],
        activeStepIndex: null,
        activeStepTitle: null,
        activeQueries: null,
        stepActivityStatus: null,
        findingsByStep: [],
        durationMs: null,
        assistantMessageId: null,
      }
    );
  }

  const prevItems = prev?.planItems ?? [];
  const prevTitle = prev?.planTitle ?? null;
  const planItems =
    p.planItems?.length ? p.planItems : prevItems;
  const planTitle =
    typeof p.planTitle === "string" && p.planTitle.trim()
      ? p.planTitle.trim()
      : prevTitle;

  if (p.phase === "generating_plan") {
    return {
      uiPhase: "generating_plan",
      planTitle: null,
      planItems: [],
      activeStepIndex: null,
      activeStepTitle: null,
      activeQueries: null,
      stepActivityStatus: null,
      findingsByStep: [],
      durationMs: null,
      assistantMessageId: null,
    };
  }

  if (p.phase === "plan_ready") {
    return {
      uiPhase: "plan_ready",
      planTitle: planTitle ?? null,
      planItems,
      activeStepIndex: null,
      activeStepTitle: null,
      activeQueries: null,
      stepActivityStatus: null,
      findingsByStep: [],
      durationMs: null,
      assistantMessageId: null,
    };
  }

  if (p.phase === "awaiting_start") {
    const assistantMessageId =
      typeof p.assistantMessageId === "string" && p.assistantMessageId.trim()
        ? p.assistantMessageId.trim()
        : (prev?.assistantMessageId ?? null);
    return {
      uiPhase: "awaiting_start",
      planTitle: planTitle ?? null,
      planItems,
      activeStepIndex: null,
      activeStepTitle: null,
      activeQueries: null,
      stepActivityStatus: null,
      findingsByStep: [],
      durationMs: prev?.durationMs ?? null,
      assistantMessageId,
    };
  }

  if (p.phase === "step") {
    const idx = typeof p.stepIndex === "number" ? p.stepIndex : prev?.activeStepIndex ?? null;
    const itemsForTitles = prevItems.length ? prevItems : planItems;
    const title =
      typeof p.stepTitle === "string"
        ? p.stepTitle
        : (typeof idx === "number" ? planItemTitleAt(itemsForTitles, idx) : null) ??
          prev?.activeStepTitle ??
          null;
    const status = typeof p.status === "string" ? p.status : prev?.stepActivityStatus ?? null;

    const sameStepAsPrev =
      typeof idx === "number" &&
      typeof prev?.activeStepIndex === "number" &&
      idx === prev.activeStepIndex;

    let activeQueries: string[] | null = null;
    if (status === "searching" && p.queries?.length) {
      activeQueries = p.queries;
    } else if ((status === "reviewing" || status === "summarizing") && sameStepAsPrev) {
      activeQueries = prev?.activeQueries ?? null;
    } else if (status === "thinking") {
      activeQueries = null;
    } else {
      activeQueries = p.queries?.length ? p.queries : null;
    }

    let findingsByStep = [...(prev?.findingsByStep ?? [])];
    if (status === "step_done" && typeof p.stepIndex === "number" && typeof p.finding === "string") {
      const entry = {
        title:
          (typeof p.stepTitle === "string" ? p.stepTitle : null) ??
          planItemTitleAt(itemsForTitles, p.stepIndex) ??
          `Step ${p.stepIndex + 1}`,
        finding: p.finding,
        ...(p.queries?.length ? { queries: p.queries } : {}),
      };
      const next = [...findingsByStep];
      while (next.length <= p.stepIndex) {
        next.push({ title: "", finding: "" });
      }
      next[p.stepIndex] = entry;
      findingsByStep = next;
    }

    return {
      uiPhase: "executing",
      planTitle: prevTitle ?? planTitle ?? null,
      planItems: prevItems.length ? prevItems : planItems,
      activeStepIndex: idx,
      activeStepTitle: title,
      activeQueries,
      stepActivityStatus: status,
      findingsByStep,
      durationMs: prev?.durationMs ?? null,
      assistantMessageId: prev?.assistantMessageId ?? null,
    };
  }

  if (p.phase === "synthesizing") {
    return {
      uiPhase: "synthesizing",
      planTitle: prevTitle ?? planTitle ?? null,
      planItems: prevItems.length ? prevItems : planItems,
      activeStepIndex: null,
      activeStepTitle: null,
      activeQueries: null,
      stepActivityStatus: null,
      findingsByStep: prev?.findingsByStep ?? [],
      durationMs: prev?.durationMs ?? null,
      assistantMessageId: prev?.assistantMessageId ?? null,
    };
  }

  if (p.phase === "complete" && p.stepResults?.length) {
    const durationMs =
      typeof p.durationMs === "number" && Number.isFinite(p.durationMs) && p.durationMs >= 0
        ? p.durationMs
        : (prev?.durationMs ?? null);
    return {
      uiPhase: "complete",
      planTitle: planTitle ?? prevTitle ?? null,
      planItems: planItems.length ? planItems : prevItems,
      activeStepIndex: null,
      activeStepTitle: null,
      activeQueries: null,
      stepActivityStatus: null,
      findingsByStep: p.stepResults.map((r) => ({
        title: r.title,
        finding: r.finding,
        ...(r.queries?.length ? { queries: r.queries } : {}),
      })),
      durationMs,
      assistantMessageId: prev?.assistantMessageId ?? null,
    };
  }

  return (
    prev ?? {
      uiPhase: p.phase,
      planTitle: planTitle ?? null,
      planItems,
      activeStepIndex: null,
      activeStepTitle: null,
      activeQueries: null,
      stepActivityStatus: null,
      findingsByStep: [],
      durationMs: null,
      assistantMessageId: null,
    }
  );
}
