import type { AppConfig } from "@prisma/client";
import type { User } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  buildStackedSystemTextForChatId,
  getProjectWorkspaceForUserChat,
  prependSystemMessages,
} from "@/lib/chat-system-context";
import { formatMessagesForSearchContext } from "@/lib/search-query-conversation-context";
import { generateDeepResearchPlan } from "@/lib/deep-research-plan";
import type { DeepResearchPlanItem } from "@/lib/deep-research-types";
import {
  emitStreamEvent,
  endStream,
  getActiveStream,
  setStreamAssistantMessageId,
} from "@/lib/stream-registry";
import {
  assessDeepResearchStepCoverage,
  DEEP_RESEARCH_MAX_SNIPPETS_PER_STEP,
  DEEP_RESEARCH_MAX_STEP_ROUNDS,
  finalizeStepQueries,
  formatDeepResearchSynthesisContext,
  generateDeepResearchRefinementQueries,
  generateDeepResearchStepQueries,
  hasSubstantiveSearchContext,
  isThinSearchEvidence,
  isWeakStepFinding,
  keywordFallbackQueries,
  mergeAccumulatedSearchResults,
  runSearchesForQueries,
  summarizeStepFinding,
  takeFreshStepQueries,
  type DeepResearchStepResult,
} from "@/lib/deep-research-steps";
import {
  detectTailTripletRepeat,
  REPETITION_TAIL_CHECK_INTERVAL,
  StreamRepetitionDetector,
} from "@/lib/stream-repetition";
import {
  ensureOllamaModelReady,
  isUnusableChatTitle,
  mergeStreamField,
  ollamaChatStream,
  ollamaKeepAliveFromAppConfigMinutes,
  ollamaSuggestChatTitle,
  parseOllamaChatDoneChunk,
  titleFallbackFromUserExcerpt,
  titleSemanticFallbackFromUserExcerpt,
  type OllamaChatMessage,
  type OllamaStreamDoneStats,
} from "@/lib/ollama";
import type { SearxngResult } from "@/lib/searxng-client";
import { ensureOllamaGpuOrRecoverWithEvents } from "@/lib/ollama-gpu-recovery";
import { formatWebSearchContextBlock } from "@/lib/web-search-context";

const PARTIAL_PERSIST_MS = 3000;

function injectBeforeLastUser(
  messages: OllamaChatMessage[],
  context: string
): OllamaChatMessage[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role === "user") {
      const copy = [...messages];
      copy.splice(i, 0, { role: "system", content: context });
      return copy;
    }
  }
  return messages;
}

function rowsToOllama(rows: { role: string; content: string }[]): OllamaChatMessage[] {
  return rows.map((m) => ({
    role: m.role as "user" | "assistant" | "system",
    content: m.content,
  }));
}

function finishStreamIfActive(registryChatId: string, status: "completed" | "failed", err?: string) {
  const cur = getActiveStream(registryChatId);
  if (cur?.status === "active") {
    endStream(registryChatId, status, err ?? null);
  }
}

export type DeepResearchPlanParams = {
  signal: AbortSignal;
  chatId: string;
  registryChatId: string;
  userMessageId: string | null;
  userExcerptForTitle: string;
  lastUserPlainText: string;
  /** Same stack as the main chat (system + history) so the plan can use thread context. */
  ollamaMessages: OllamaChatMessage[];
  baseUrl: string;
  modelTrim: string;
  numCtx: number;
  /** Context for TITLE_MODEL when it differs from the chat model. */
  titleNumCtx: number;
  /** Ollama `keep_alive` for plan generation and title (from admin minutes). */
  ollamaKeepAlive: string;
  autoTitleChats: boolean;
};

export async function runDeepResearchPlan(params: DeepResearchPlanParams): Promise<void> {
  const {
    signal,
    chatId,
    registryChatId,
    userMessageId,
    userExcerptForTitle,
    lastUserPlainText,
    ollamaMessages,
    baseUrl,
    modelTrim,
    numCtx,
    titleNumCtx,
    ollamaKeepAlive,
    autoTitleChats,
  } = params;

  const send = (obj: Record<string, unknown>) => emitStreamEvent(registryChatId, obj);

  try {
    send({
      type: "start",
      userMessageId,
      regenerate: false,
    });
    await ensureOllamaModelReady(baseUrl, modelTrim, { numCtx, signal, keepAlive: ollamaKeepAlive });
    if (signal.aborted) {
      send({ type: "error", message: "Research plan cancelled." });
      send({ type: "done", stats: { model: modelTrim } });
      finishStreamIfActive(registryChatId, "failed", "Cancelled");
      return;
    }
    try {
      await ensureOllamaGpuOrRecoverWithEvents({
        baseUrl,
        model: modelTrim,
        numCtx,
        keepAlive: ollamaKeepAlive,
        send,
        signal,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Ollama GPU recovery failed";
      send({ type: "error", message: msg });
      send({ type: "done", stats: { model: modelTrim, streamFailed: true } });
      finishStreamIfActive(registryChatId, "failed", msg);
      return;
    }
    if (signal.aborted) {
      send({ type: "error", message: "Research plan cancelled." });
      send({ type: "done", stats: { model: modelTrim } });
      finishStreamIfActive(registryChatId, "failed", "Cancelled");
      return;
    }
    send({ type: "deepResearch", phase: "generating_plan" });
    const stackedPreamble = await buildStackedSystemTextForChatId(chatId);
    const plan = await generateDeepResearchPlan(baseUrl, modelTrim, lastUserPlainText, {
      stackedSystemPreamble: stackedPreamble || null,
      conversationMessages: ollamaMessages,
      numCtx,
      keepAlive: ollamaKeepAlive,
    });
    send({
      type: "deepResearch",
      phase: "plan_ready",
      planTitle: plan.planTitle,
      planItems: plan.items,
    });

    const metaPayload = {
      model: modelTrim,
      deepResearch: {
        version: 1,
        phase: "awaiting_start" as const,
        planTitle: plan.planTitle,
        items: plan.items,
        userTaskPreview: lastUserPlainText.slice(0, 240),
      },
    };

    const assistantRow = await prisma.message.create({
      data: {
        chatId,
        role: "assistant",
        content: "",
        thinking: null,
        responseMeta: JSON.stringify(metaPayload),
      },
    });
    setStreamAssistantMessageId(registryChatId, assistantRow.id);

    send({
      type: "deepResearch",
      phase: "awaiting_start",
      planTitle: plan.planTitle,
      planItems: plan.items,
      assistantMessageId: assistantRow.id,
    });
    send({
      type: "done",
      stats: metaPayload,
      assistantMessageId: assistantRow.id,
    });

    void (async () => {
      try {
        const assistantCountAfter = await prisma.message.count({
          where: { chatId, role: "assistant" },
        });

        let excerptForTitle = userExcerptForTitle.trim();
        if (!excerptForTitle) {
          const lastUser = await prisma.message.findFirst({
            where: { chatId, role: "user" },
            orderBy: { createdAt: "desc" },
            select: { content: true },
          });
          excerptForTitle = lastUser?.content?.trim() ?? "";
        }

        const shouldAutoTitle = assistantCountAfter === 1 && autoTitleChats;

        if (shouldAutoTitle) {
          const baseExcerpt = excerptForTitle.trim() || "Chat";
          const semantic = titleSemanticFallbackFromUserExcerpt(baseExcerpt);
          let t: string;
          if (semantic) {
            t = semantic;
          } else {
            let nextTitle: string | null = null;
            try {
              nextTitle = await ollamaSuggestChatTitle(baseUrl, modelTrim, baseExcerpt, "", {
                numCtx: titleNumCtx,
                signal,
                keepAlive: ollamaKeepAlive,
              });
            } catch {
              nextTitle = null;
            }
            const raw = nextTitle?.trim() ?? "";
            if (raw && !isUnusableChatTitle(raw)) {
              t = raw;
            } else {
              t =
                titleSemanticFallbackFromUserExcerpt(baseExcerpt) ??
                titleFallbackFromUserExcerpt(baseExcerpt);
            }
          }
          t = t.trim().slice(0, 200) || "New chat";
          await prisma.chat.update({
            where: { id: chatId },
            data: { title: t, updatedAt: new Date() },
          });
        } else {
          await prisma.chat.update({
            where: { id: chatId },
            data: { updatedAt: new Date() },
          });
        }
      } catch {
        /* best-effort title / bump */
      }
    })();

    finishStreamIfActive(registryChatId, "completed");
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Research plan failed";
    send({ type: "error", message: msg });
    send({ type: "done", stats: { model: modelTrim } });
    finishStreamIfActive(registryChatId, "failed", msg);
  }
}

export type DeepResearchExecuteParams = {
  signal: AbortSignal;
  chatId: string;
  registryChatId: string;
  planAssistantMessageId: string;
  planSteps: DeepResearchPlanItem[];
  baseUrl: string;
  modelTrim: string;
  fullUser: User;
  appCfg: AppConfig;
  previousMeta: Record<string, unknown>;
  numCtx: number;
};

export async function runDeepResearchExecute(params: DeepResearchExecuteParams): Promise<void> {
  const {
    signal,
    chatId,
    registryChatId,
    planAssistantMessageId,
    planSteps,
    baseUrl,
    modelTrim,
    fullUser,
    appCfg,
    previousMeta,
    numCtx,
  } = params;

  const send = (obj: Record<string, unknown>) => emitStreamEvent(registryChatId, obj);
  const ollamaKeepAlive = ollamaKeepAliveFromAppConfigMinutes(appCfg.ollamaModelKeepAliveMinutes);

  let accumulated = "";
  let lastStats: OllamaStreamDoneStats = {};
  let streamError: string | null = null;
  let userTask = "";
  let planTitleForMeta = "Research plan";
  let researchExecuteStartedAt = Date.now();
  let lastPartialPersist = 0;

  try {
    send({
      type: "start",
      userMessageId: null,
      regenerate: false,
      planAssistantMessageId,
    });

    const ordered = await prisma.message.findMany({
      where: { chatId },
      orderBy: { createdAt: "asc" },
      select: { id: true, role: true, content: true },
    });
    const planIdx = ordered.findIndex((m) => m.id === planAssistantMessageId);
    if (planIdx <= 0) {
      send({ type: "error", message: "Invalid research plan message." });
      send({
        type: "done",
        stats: { model: modelTrim },
        assistantMessageId: planAssistantMessageId,
      });
      finishStreamIfActive(registryChatId, "failed", "Invalid plan");
      return;
    }
    const prev = ordered[planIdx - 1]!;
    userTask =
      prev.role === "user"
        ? prev.content
        : ordered.filter((m) => m.role === "user").pop()?.content ?? "";

    const prevDr = previousMeta.deepResearch as Record<string, unknown> | undefined;
    planTitleForMeta =
      typeof prevDr?.planTitle === "string" && prevDr.planTitle.trim()
        ? prevDr.planTitle.trim().slice(0, 200)
        : "Research plan";

    const projectWorkspace = await getProjectWorkspaceForUserChat(chatId, fullUser.id);
    const historyBeforePlan = ordered
      .slice(0, planIdx)
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));
    const stepQueryMessages = await prependSystemMessages(fullUser, historyBeforePlan, {
      projectWorkspace,
    });
    const stepQueryConversationContext = formatMessagesForSearchContext(stepQueryMessages);
    const drOllamaCtx = {
      numCtx,
      keepAlive: ollamaKeepAlive,
      conversationContext: stepQueryConversationContext,
    };

    async function resetAwaitingStart() {
      const dr = {
        version: 1,
        phase: "awaiting_start" as const,
        planTitle: planTitleForMeta,
        items: planSteps,
        userTaskPreview: userTask.slice(0, 240),
      };
      await prisma.message.update({
        where: { id: planAssistantMessageId },
        data: {
          responseMeta: JSON.stringify({
            ...previousMeta,
            model: modelTrim,
            deepResearch: dr,
          }),
        },
      });
    }

    async function persistExecuteProgress(
      stepResults: DeepResearchStepResult[],
      partialAnswer: string
    ) {
      const metaPayload = {
        ...previousMeta,
        model: modelTrim,
        deepResearch: {
          version: 1,
          phase: "in_progress" as const,
          planTitle: planTitleForMeta,
          items: planSteps,
          userTaskPreview: userTask.slice(0, 240),
          streaming: true,
          stepResults: stepResults.map((r) => ({
            title: r.title,
            queries: r.queries,
            finding: r.finding,
            ...(r.searchError ? { searchError: r.searchError } : {}),
          })),
        },
      };
      await prisma.message.update({
        where: { id: planAssistantMessageId },
        data: {
          content: partialAnswer,
          responseMeta: JSON.stringify(metaPayload),
        },
      });
    }

    await ensureOllamaModelReady(baseUrl, modelTrim, { numCtx, signal, keepAlive: ollamaKeepAlive });

    const inProgressMeta = {
      ...previousMeta,
      model: modelTrim,
      deepResearch: {
        version: 1,
        phase: "in_progress" as const,
        planTitle: planTitleForMeta,
        items: planSteps,
        userTaskPreview: userTask.slice(0, 240),
      },
    };
    await prisma.message.update({
      where: { id: planAssistantMessageId },
      data: { responseMeta: JSON.stringify(inProgressMeta) },
    });

    researchExecuteStartedAt = Date.now();
    const stepResults: DeepResearchStepResult[] = [];

    const maybePersistProgress = async (partialAnswer: string) => {
      const now = Date.now();
      if (now - lastPartialPersist < PARTIAL_PERSIST_MS) return;
      lastPartialPersist = now;
      try {
        await persistExecuteProgress(stepResults, partialAnswer);
      } catch {
        /* ignore */
      }
    };

    for (let i = 0; i < planSteps.length; i++) {
      if (signal.aborted) break;
      const item = planSteps[i]!;
      const stepTitle = item.title.trim() || `Step ${i + 1}`;
      const queriesUsed: string[] = [];
      const seenQueryKeys = new Set<string>();
      const rememberQueries = (batch: string[]) => {
        for (const q of batch) {
          const t = q.trim();
          if (!t) continue;
          const k = t.toLowerCase().replace(/\s+/g, " ");
          if (seenQueryKeys.has(k)) continue;
          seenQueryKeys.add(k);
          queriesUsed.push(t);
        }
      };

      let accumulatedSearch: SearxngResult[] = [];
      const stepErrors: string[] = [];

      send({
        type: "deepResearch",
        phase: "step",
        stepIndex: i,
        stepTitle,
        status: "thinking",
        stepRound: 1,
      });

      let queries = finalizeStepQueries(
        await generateDeepResearchStepQueries(baseUrl, modelTrim, userTask, item, drOllamaCtx),
        userTask,
        item
      );

      for (let round = 0; round < DEEP_RESEARCH_MAX_STEP_ROUNDS; round++) {
        if (signal.aborted) break;

        if (round > 0) {
          send({
            type: "deepResearch",
            phase: "step",
            stepIndex: i,
            stepTitle,
            status: "thinking",
            stepRound: round + 1,
          });
        }

        rememberQueries(queries);

        send({
          type: "deepResearch",
          phase: "step",
          stepIndex: i,
          stepTitle,
          status: "searching",
          queries,
          stepRound: round + 1,
        });

        const { merged, errors } = await runSearchesForQueries(appCfg, queries, {
          maxMergedResults: 10,
        });
        const batchHits = merged.length;
        for (const e of errors) {
          if (!stepErrors.includes(e)) stepErrors.push(e);
        }

        accumulatedSearch = mergeAccumulatedSearchResults(
          accumulatedSearch,
          merged,
          DEEP_RESEARCH_MAX_SNIPPETS_PER_STEP
        );

        if (round === DEEP_RESEARCH_MAX_STEP_ROUNDS - 1) break;

        send({
          type: "deepResearch",
          phase: "step",
          stepIndex: i,
          stepTitle,
          status: "reviewing",
          stepRound: round + 1,
        });

        const digest = formatWebSearchContextBlock(accumulatedSearch);

        let assessment: Awaited<ReturnType<typeof assessDeepResearchStepCoverage>>;
        if (batchHits === 0 || accumulatedSearch.length < 2) {
          assessment = { sufficient: false, followUpQueries: [] };
        } else {
          assessment = await assessDeepResearchStepCoverage(
            baseUrl,
            modelTrim,
            userTask,
            item,
            digest,
            round + 1,
            drOllamaCtx
          );
        }

        if (assessment.sufficient && !isThinSearchEvidence(accumulatedSearch)) break;

        let next = takeFreshStepQueries(assessment.followUpQueries, queriesUsed);
        if (next.length < 2) {
          next = await generateDeepResearchRefinementQueries(
            baseUrl,
            modelTrim,
            userTask,
            item,
            queriesUsed,
            digest,
            drOllamaCtx
          );
          next = takeFreshStepQueries(next, queriesUsed);
        }
        if (next.length < 2) {
          next = takeFreshStepQueries(keywordFallbackQueries(userTask, item), queriesUsed);
        }
        if (next.length < 2) {
          next = takeFreshStepQueries(
            finalizeStepQueries(
              [
                `${userTask.slice(0, 70)} ${stepTitle.slice(0, 40)}`,
                `${stepTitle.slice(0, 55)} buy guide`,
              ],
              userTask,
              item
            ),
            queriesUsed
          );
        }
        if (next.length < 2) break;

        queries = next;
      }

      const searchError = stepErrors.length ? stepErrors[0] : undefined;
      let contextBlock = formatWebSearchContextBlock(accumulatedSearch);

      send({
        type: "deepResearch",
        phase: "step",
        stepIndex: i,
        stepTitle,
        status: "summarizing",
        queries: queriesUsed,
      });

      let finding = await summarizeStepFinding(baseUrl, modelTrim, item, contextBlock, {
        numCtx,
        keepAlive: ollamaKeepAlive,
      });

      let rescueRound = 0;
      const maxRescueRounds = 4;
      while (
        rescueRound < maxRescueRounds &&
        queriesUsed.length < 44 &&
        (isWeakStepFinding(finding) ||
          isThinSearchEvidence(accumulatedSearch) ||
          !hasSubstantiveSearchContext(contextBlock))
      ) {
        rescueRound += 1;
        send({
          type: "deepResearch",
          phase: "step",
          stepIndex: i,
          stepTitle,
          status: "thinking",
          stepRound: DEEP_RESEARCH_MAX_STEP_ROUNDS + rescueRound,
        });

        let extra = await generateDeepResearchRefinementQueries(
          baseUrl,
          modelTrim,
          userTask,
          item,
          queriesUsed,
          contextBlock,
          drOllamaCtx
        );
        extra = takeFreshStepQueries(extra, queriesUsed);
        if (extra.length < 2) {
          extra = takeFreshStepQueries(keywordFallbackQueries(userTask, item), queriesUsed);
        }
        if (extra.length < 2) {
          extra = takeFreshStepQueries(
            finalizeStepQueries(
              [
                `${userTask.slice(0, 80)} ${new Date().getFullYear()}`,
                `${stepTitle.slice(0, 50)} hardware forum`,
              ],
              userTask,
              item
            ),
            queriesUsed
          );
        }
        if (extra.length < 2) break;

        rememberQueries(extra);
        send({
          type: "deepResearch",
          phase: "step",
          stepIndex: i,
          stepTitle,
          status: "searching",
          queries: extra,
          stepRound: DEEP_RESEARCH_MAX_STEP_ROUNDS + rescueRound,
        });
        const { merged: m2, errors: err2 } = await runSearchesForQueries(appCfg, extra, {
          maxMergedResults: 12,
        });
        for (const e of err2) {
          if (!stepErrors.includes(e)) stepErrors.push(e);
        }
        accumulatedSearch = mergeAccumulatedSearchResults(
          accumulatedSearch,
          m2,
          DEEP_RESEARCH_MAX_SNIPPETS_PER_STEP
        );
        contextBlock = formatWebSearchContextBlock(accumulatedSearch);
        send({
          type: "deepResearch",
          phase: "step",
          stepIndex: i,
          stepTitle,
          status: "summarizing",
          queries: queriesUsed,
        });
        finding = await summarizeStepFinding(baseUrl, modelTrim, item, contextBlock, {
          numCtx,
          keepAlive: ollamaKeepAlive,
        });
      }

      stepResults.push({
        title: stepTitle,
        queries: queriesUsed,
        finding,
        ...(searchError ? { searchError } : {}),
      });

      send({
        type: "deepResearch",
        phase: "step",
        stepIndex: i,
        stepTitle,
        status: "step_done",
        queries: queriesUsed,
        finding,
      });

      await maybePersistProgress(accumulated);
    }

    if (signal.aborted) {
      await resetAwaitingStart();
      send({
        type: "done",
        stats: { model: modelTrim },
        assistantMessageId: planAssistantMessageId,
      });
      finishStreamIfActive(registryChatId, "completed");
      return;
    }

    const contextText = formatDeepResearchSynthesisContext(userTask, stepResults);
    const historyRows = ordered
      .filter((m) => m.id !== planAssistantMessageId)
      .map((m) => ({ role: m.role, content: m.content }));

    let ollamaMessages = rowsToOllama(historyRows);
    ollamaMessages = await prependSystemMessages(fullUser, ollamaMessages, {
      projectWorkspace,
    });
    ollamaMessages = injectBeforeLastUser(ollamaMessages, contextText);

    send({ type: "deepResearch", phase: "synthesizing" });

    try {
      await ensureOllamaGpuOrRecoverWithEvents({
        baseUrl,
        model: modelTrim,
        numCtx,
        keepAlive: ollamaKeepAlive,
        send,
        signal,
      });
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : "Ollama GPU recovery failed";
      await resetAwaitingStart();
      send({ type: "error", message: errMsg });
      send({
        type: "done",
        stats: { model: modelTrim, streamFailed: true },
        assistantMessageId: planAssistantMessageId,
      });
      finishStreamIfActive(registryChatId, "failed", errMsg);
      return;
    }

    const ollamaRes = await ollamaChatStream(baseUrl, modelTrim, ollamaMessages, {
      keepAlive: ollamaKeepAlive,
      signal,
      ollamaOptions: { num_ctx: numCtx },
    });

    if (!ollamaRes.ok) {
      const errText = await ollamaRes.text().catch(() => "");
      streamError = `Ollama request failed: ${errText || ollamaRes.statusText}`;
      await resetAwaitingStart();
      send({ type: "error", message: streamError });
      send({
        type: "done",
        stats: { model: modelTrim },
        assistantMessageId: planAssistantMessageId,
      });
      finishStreamIfActive(registryChatId, "failed", streamError);
      return;
    }

    if (!ollamaRes.body) {
      streamError = "Empty stream from Ollama";
      await resetAwaitingStart();
      send({ type: "error", message: streamError });
      send({
        type: "done",
        stats: { model: modelTrim },
        assistantMessageId: planAssistantMessageId,
      });
      finishStreamIfActive(registryChatId, "failed", streamError);
      return;
    }

    const reader = ollamaRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const repetitionEnabled = appCfg.repetitionLoopProtectionEnabled !== false;
    const contentRep = new StreamRepetitionDetector();
    let lastContentTailAt = 0;
    let streamHaltReason: null | "repetition" = null;

    function haltForRepetition() {
      if (streamHaltReason) return;
      streamHaltReason = "repetition";
      send({
        type: "notice",
        code: "repetition_loop",
        message:
          "This response was stopped automatically because the model appeared to be stuck repeating itself. You can edit your message or try again.",
      });
      console.warn("[deep-research] repetition loop halted", {
        registryChatId,
        planAssistantMessageId,
      });
      try {
        getActiveStream(registryChatId)?.abort.abort();
      } catch {
        /* ignore */
      }
    }

    function processChunk(trimmed: string) {
      if (streamHaltReason) return;
      let chunk: Record<string, unknown>;
      try {
        chunk = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        return;
      }
      const msg = chunk.message as { content?: string } | undefined;
      const cDelta = msg?.content ?? "";

      if (chunk.done === true) {
        lastStats = { ...lastStats, ...parseOllamaChatDoneChunk(chunk) };
      }

      if (cDelta) {
        accumulated = mergeStreamField(accumulated, cDelta);
        if (repetitionEnabled) {
          if (contentRep.feed(cDelta)) {
            haltForRepetition();
            return;
          }
          if (accumulated.length >= lastContentTailAt + REPETITION_TAIL_CHECK_INTERVAL) {
            lastContentTailAt = accumulated.length;
            if (detectTailTripletRepeat(accumulated)) {
              haltForRepetition();
              return;
            }
          }
        }
        send({ type: "delta", fullContent: accumulated });
      }
    }

    try {
      while (true) {
        if (signal.aborted) {
          try {
            await reader.cancel();
          } catch {
            /* ignore */
          }
          break;
        }
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          processChunk(trimmed);
          if (streamHaltReason) break;
        }
        void maybePersistProgress(accumulated);
        if (streamHaltReason) break;
      }
      if (buffer.trim() && !streamHaltReason) {
        processChunk(buffer.trim());
      }
    } catch (e) {
      streamError = e instanceof Error ? e.message : "Stream error";
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
    }

    if (streamHaltReason) {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
    }

    const stoppedByUser = signal.aborted && streamHaltReason !== "repetition";

    async function persistCompleteAnswer() {
      const durationMs = Math.max(0, Date.now() - researchExecuteStartedAt);
      const metaPayload = {
        ...lastStats,
        model: modelTrim,
        streaming: false,
        ...(stoppedByUser ? { stoppedByUser: true } : {}),
        ...(streamHaltReason === "repetition"
          ? { stoppedByRepetition: true, stopReason: "repetition_loop" as const }
          : {}),
        deepResearch: {
          version: 1,
          phase: "complete" as const,
          planTitle: planTitleForMeta,
          items: planSteps,
          durationMs,
          stepResults: stepResults.map((r) => ({
            title: r.title,
            queries: r.queries,
            finding: r.finding,
            ...(r.searchError ? { searchError: r.searchError } : {}),
          })),
          userTaskPreview: userTask.slice(0, 240),
        },
      };

      await prisma.message.update({
        where: { id: planAssistantMessageId },
        data: {
          content: accumulated,
          thinking: null,
          responseMeta: JSON.stringify(metaPayload),
        },
      });

      await prisma.chat.update({
        where: { id: chatId },
        data: { updatedAt: new Date() },
      });

      send({
        type: "deepResearch",
        phase: "complete",
        planTitle: planTitleForMeta,
        planItems: planSteps,
        durationMs,
        stepResults: metaPayload.deepResearch.stepResults,
      });

      send({
        type: "done",
        stats: metaPayload,
        assistantMessageId: planAssistantMessageId,
      });
    }

    if (streamError) {
      send({ type: "error", message: streamError });
      if (accumulated.trim()) {
        await persistCompleteAnswer();
      } else {
        await resetAwaitingStart();
        send({
          type: "done",
          stats: { model: modelTrim },
          assistantMessageId: planAssistantMessageId,
        });
      }
      finishStreamIfActive(registryChatId, "failed", streamError);
    } else if (stoppedByUser && !accumulated.trim()) {
      await resetAwaitingStart();
      send({
        type: "done",
        stats: { model: modelTrim },
        assistantMessageId: planAssistantMessageId,
      });
      finishStreamIfActive(registryChatId, "completed");
    } else {
      await persistCompleteAnswer();
      finishStreamIfActive(registryChatId, "completed");
    }
  } catch (e) {
    streamError = e instanceof Error ? e.message : "Research failed";
    send({ type: "error", message: streamError });
    try {
      const drMeta = previousMeta.deepResearch as Record<string, unknown> | undefined;
      const pt =
        typeof drMeta?.planTitle === "string" && drMeta.planTitle.trim()
          ? drMeta.planTitle.trim().slice(0, 200)
          : "Research plan";
      const dr = {
        version: 1,
        phase: "awaiting_start" as const,
        planTitle: pt,
        items: planSteps,
        userTaskPreview: userTask.slice(0, 240),
      };
      await prisma.message.update({
        where: { id: planAssistantMessageId },
        data: {
          responseMeta: JSON.stringify({
            ...previousMeta,
            model: modelTrim,
            deepResearch: dr,
          }),
        },
      });
    } catch {
      /* ignore */
    }
    send({
      type: "done",
      stats: { model: modelTrim },
      assistantMessageId: planAssistantMessageId,
    });
    finishStreamIfActive(registryChatId, "failed", streamError);
  }
}

export function parseDeepResearchPhase(
  responseMeta: string | null | undefined
): string | null {
  if (!responseMeta?.trim()) return null;
  try {
    const o = JSON.parse(responseMeta) as { deepResearch?: { phase?: string } };
    return typeof o.deepResearch?.phase === "string" ? o.deepResearch.phase : null;
  } catch {
    return null;
  }
}
