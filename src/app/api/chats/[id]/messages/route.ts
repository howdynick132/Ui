import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getOrCreateAppConfig } from "@/lib/app-config";
import { clampConcurrentStreamsSetting } from "@/lib/concurrent-stream-limit";
import {
  CALIBRATION_SSE_MESSAGE,
  ensureUiModelCalibratedIfNeeded,
  needsCalibration,
  resolveNumCtxForUi,
} from "@/lib/model-context-calibration";
import { getProjectWorkspaceForUserChat, prependSystemMessages } from "@/lib/chat-system-context";
import { userHadMemoriesInjected } from "@/lib/memory-proposal";
import { userCreativityTemperature } from "@/lib/user-preference-prompt";
import { serializeChatForClient } from "@/lib/chat-with-project";
import { runDetailedWebSearchForMessage } from "@/lib/detailed-web-search";
import { runWebSearchForMessage } from "@/lib/web-search-orchestrator";
import {
  appendWebSearchAddendumToMessages,
  buildWebSearchAnswerFallbackPrompt,
  buildWebSearchFollowUpAddendum,
  buildWebSearchSystemAddendum,
  firstWebSearchToolCall,
  hasWebSearchToolCall,
  extractAnswerFromThinkingStrict,
  extractFinalAnswer,
  extractPostSearchReasoningFromContent,
  finalizeWebSearchAnswer,
  hasSubstantiveAnswerContent,
  mergePreAndPostSearchThinking,
  isInternalPlanningContent,
  isIntroLikePrefix,
  modelSupportsTools,
  shouldTreatContentAsPreSearchStatus,
  parseWebSearchFrequency,
  resolveIntroBeforeWebSearch,
  resolveWebSearchToolEnabled,
  splitIntroFromPreSearchContent,
  WEB_SEARCH_TOOL,
  type WebSearchFrequency,
} from "@/lib/web-search-tool";
import { resolveLiveThinkingSegments, resolvePostSearchThinkingText } from "@/lib/thinking-segments";

const WEB_SEARCH_HEARTBEAT_MS = 8_000;
import {
  effectiveMimeFromParts,
  MAX_ATTACHMENT_BASE64_CHARS,
  MAX_TOTAL_ATTACHMENTS_BASE64,
  normalizeAttachmentBase64,
} from "@/lib/chat-client";
import {
  consumeOllamaChatStream,
  effectiveOllamaBase,
  envTitleModelName,
  fetchOllamaModelShowCapabilitiesCached,
  isUnusableChatTitle,
  mergeStreamField,
  ollamaChatOnce,
  ollamaChatStream,
  ollamaKeepAliveFromAppConfigMinutes,
  ollamaSuggestChatTitle,
  titleFallbackFromUserExcerpt,
  titleSemanticFallbackFromUserExcerpt,
  type ChatMessage,
  type OllamaChatMessage,
  type OllamaStreamDoneStats,
} from "@/lib/ollama";
import {
  parseDeepResearchPhase,
  runDeepResearchExecute,
  runDeepResearchPlan,
} from "@/lib/deep-research-handlers";
import {
  createRegistrySseResponse,
  emitStreamEvent,
  endStream,
  getActiveStream,
  getLiveJobSnapshot,
  hasActiveStream,
  registerStream,
} from "@/lib/stream-registry";
import {
  detectTailTripletRepeat,
  REPETITION_TAIL_CHECK_INTERVAL,
  StreamRepetitionDetector,
} from "@/lib/stream-repetition";
import { ensureOllamaGpuOrRecoverWithEvents } from "@/lib/ollama-gpu-recovery";
import { ThinkingRateEstimator } from "@/lib/thinking-rate";
import { z } from "zod";

const PARTIAL_CHAT_PERSIST_MS = 3000;

function streamConflictResponse() {
  return new Response(
    JSON.stringify({
      error: "A response is already being generated for this chat.",
      code: "STREAM_ACTIVE",
    }),
    { status: 409, headers: { "Content-Type": "application/json" } }
  );
}

function concurrentStreamsLimitResponse() {
  return new Response(
    JSON.stringify({
      error: "Too many chats are generating at once. Wait for one to finish or ask an admin to raise the limit.",
      code: "CONCURRENT_LIMIT",
    }),
    { status: 409, headers: { "Content-Type": "application/json" } }
  );
}

const attachmentSchema = z.object({
  name: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(120),
  data: z.string().min(1).max(MAX_ATTACHMENT_BASE64_CHARS),
});

const deepResearchPlanItemSchema = z.object({
  title: z.string().min(1).max(200),
  detail: z.string().max(4000).optional().default(""),
});

const postSchema = z
  .object({
    content: z.string().max(100_000).optional().default(""),
    attachments: z.array(attachmentSchema).max(8).optional(),
    regenerateAssistantId: z.string().optional(),
    regenerateStyle: z.enum(["retry", "details", "concise"]).optional(),
    regenerateInstruction: z.string().max(2000).optional(),
    regenerateForceThinking: z.boolean().optional(),
    webSearch: z.boolean().optional(),
    webSearchMode: z.enum(["normal", "detailed"]).optional(),
    deepResearch: z.boolean().optional(),
    deepResearchExecute: z.boolean().optional(),
    planAssistantMessageId: z.string().optional(),
    planSteps: z.array(deepResearchPlanItemSchema).max(8).optional(),
  })
  .superRefine((data, ctx) => {
    let sum = 0;
    for (const a of data.attachments ?? []) {
      sum += a.data.length;
    }
    if (sum > MAX_TOTAL_ATTACHMENTS_BASE64) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Combined attachments too large (max ~${Math.round(MAX_TOTAL_ATTACHMENTS_BASE64 / 1e6)}M base64 characters).`,
        path: ["attachments"],
      });
    }
    if (data.webSearch === true && data.deepResearch === true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Web search and Research cannot be used together.",
        path: ["deepResearch"],
      });
    }
    const reg = data.regenerateAssistantId?.trim();
    if (reg && (data.deepResearch === true || data.deepResearchExecute === true)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Research cannot be combined with regenerate.",
        path: ["deepResearch"],
      });
    }
    if (data.deepResearchExecute === true) {
      if (!data.planAssistantMessageId?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "planAssistantMessageId is required.",
          path: ["planAssistantMessageId"],
        });
      }
      const steps = data.planSteps ?? [];
      if (steps.length < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "At least one plan step is required.",
          path: ["planSteps"],
        });
      }
    }
  });

type Ctx = { params: Promise<{ id: string }> };

async function recoverStaleStreamingMessagesForChat(chatId: string) {
  if (hasActiveStream(chatId)) return;
  const rows = await prisma.message.findMany({
    where: { chatId, role: "assistant" },
    select: { id: true, responseMeta: true },
  });
  for (const row of rows) {
    if (!row.responseMeta?.trim()) continue;
    let meta: Record<string, unknown>;
    try {
      meta = JSON.parse(row.responseMeta) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (meta.streaming === true) {
      const next = { ...meta, streaming: false, streamInterrupted: true };
      await prisma.message.update({
        where: { id: row.id },
        data: { responseMeta: JSON.stringify(next) },
      });
      continue;
    }
    const dr = meta.deepResearch as Record<string, unknown> | undefined;
    if (dr && typeof dr === "object" && dr.phase === "in_progress") {
      const planTitle =
        typeof dr.planTitle === "string" && dr.planTitle.trim()
          ? dr.planTitle.trim().slice(0, 200)
          : "Research plan";
      const userTaskPreview =
        typeof dr.userTaskPreview === "string" ? dr.userTaskPreview.slice(0, 240) : "";
      let items = dr.items;
      if (!Array.isArray(items)) items = [];
      const nextDr = {
        version: 1,
        phase: "awaiting_start" as const,
        planTitle,
        items,
        userTaskPreview,
      };
      await prisma.message.update({
        where: { id: row.id },
        data: {
          responseMeta: JSON.stringify({
            ...meta,
            deepResearch: nextDr,
          }),
        },
      });
    }
  }
}

function injectWebSearchSystem(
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

function stripDataUrlPrefix(raw: string): string {
  return raw.replace(/^data:[^;]+;base64,/, "");
}

function mimeIsBinaryFamily(mime: string): boolean {
  if (mime.startsWith("image/")) return false;
  if (mime.startsWith("audio/") || mime.startsWith("video/")) return true;
  const prefixes = [
    "application/pdf",
    "application/zip",
    "application/x-zip-compressed",
    "application/x-rar-compressed",
    "application/x-7z-compressed",
    "application/gzip",
    "application/x-tar",
    "application/msword",
    "application/vnd.ms-excel",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument",
  ];
  return prefixes.some((p) => mime.startsWith(p));
}

function bufferLooksBinary(buf: Buffer): boolean {
  if (buf.length === 0) return false;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0) return true;
  }
  const s = buf.toString("utf8");
  if (s.includes("\uFFFD")) return true;
  let ctrl = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 32 && c !== 9 && c !== 10 && c !== 13) ctrl++;
  }
  return s.length > 0 && ctrl / s.length > 0.02;
}

function buildUserContentAndImages(
  rawText: string,
  attachments: z.infer<typeof attachmentSchema>[] | undefined
): { content: string; images: string[] } {
  const images: string[] = [];
  let extra = "";
  for (const a of attachments ?? []) {
    const mime = effectiveMimeFromParts(a.name, a.mimeType);
    const b64 = stripDataUrlPrefix(a.data);
    if (mime.startsWith("image/")) {
      images.push(b64);
      continue;
    }
    let buf: Buffer;
    try {
      buf = Buffer.from(b64, "base64");
    } catch {
      extra += `\n\n### ${a.name}\n(Invalid attachment encoding.)`;
      continue;
    }
    const octetLarge = mime === "application/octet-stream" && buf.length > 512 * 1024;
    if (mimeIsBinaryFamily(mime) || octetLarge || bufferLooksBinary(buf)) {
      extra += `\n\n### ${a.name}\nBinary file (${mime}, ${buf.length} bytes) — contents not inlined. Describe the file or convert to text if the model should use it.`;
      continue;
    }
    try {
      const t = buf.toString("utf8");
      extra += `\n\n### ${a.name}\n${t}`;
    } catch {
      extra += `\n\n### ${a.name}\n(Unable to read file as text.)`;
    }
  }
  const text = rawText.trim();
  const base =
    text ||
    (images.length > 0 ? "Describe the attached image(s) or files." : "");
  const content = base + extra;
  return { content, images };
}

function attachmentsMetaJson(
  attachments: z.infer<typeof attachmentSchema>[] | undefined
): string | null {
  if (!attachments?.length) return null;
  const meta = attachments.map((a) => {
    const mimeType = effectiveMimeFromParts(a.name, a.mimeType);
    const row: { name: string; mimeType: string; data?: string } = {
      name: a.name,
      mimeType,
    };
    if (mimeType.startsWith("image/")) {
      row.data = normalizeAttachmentBase64(a.data);
    }
    return row;
  });
  return JSON.stringify(meta);
}

function historyToOllamaMessages(
  history: { role: string; content: string }[],
  imagesForLastUser: string[]
): OllamaChatMessage[] {
  return history.map((m, i) => {
    const isLastUser = i === history.length - 1 && m.role === "user";
    const base: ChatMessage = {
      role: m.role as "user" | "assistant" | "system",
      content: m.content,
    };
    if (isLastUser && imagesForLastUser.length > 0) {
      return { ...base, images: imagesForLastUser };
    }
    return base;
  });
}

function applyRegenerateStyle(
  history: { role: string; content: string }[],
  style: "retry" | "details" | "concise",
  opts?: { instruction?: string; forceThinking?: boolean }
): OllamaChatMessage[] {
  const rows = history.map((m) => ({
    role: m.role as "user" | "assistant" | "system",
    content: m.content,
  }));
  let lastUser = -1;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].role === "user") {
      lastUser = i;
      break;
    }
  }
  if (lastUser < 0) return rows;
  const instruction = opts?.instruction?.trim() ?? "";
  const suffix =
    instruction
      ? `\n\n[System note for regeneration only: Reply again to my message above. Apply this change modestly and proportionally—keep the same scope and tone. Do not mention regenerating or this note. Change requested: ${instruction}]`
      : style === "details"
        ? "\n\n[System note for regeneration only: Reply again to my message above with slightly more useful detail. Expand only where it naturally fits; for brief messages like greetings, stay brief. Do not mention regenerating or this note.]"
        : style === "concise"
          ? "\n\n[System note for regeneration only: Reply again to my message above with slightly fewer words. Trim filler only; keep the same meaning and scope. For brief messages, stay brief. Do not mention regenerating or this note.]"
          : opts?.forceThinking
            ? "\n\n(Think through this carefully step by step before answering.)"
            : "";
  if (!suffix) return rows;
  const copy = [...rows];
  copy[lastUser] = { ...copy[lastUser], content: copy[lastUser].content + suffix };
  return copy;
}

function finishChatStreamIfActive(chatId: string, status: "completed" | "failed", err?: string) {
  const cur = getActiveStream(chatId);
  if (cur?.status === "active") {
    endStream(chatId, status, err ?? null);
  }
}

async function markAssistantStreamFailed(
  assistantMessageId: string,
  modelTrim: string,
  message: string
) {
  await prisma.message.update({
    where: { id: assistantMessageId },
    data: {
      responseMeta: JSON.stringify({
        model: modelTrim,
        streaming: false,
        streamFailed: true,
        streamError: message,
      }),
    },
  });
}

const STATUS_INTRO_STREAM_CHAR_MS = 10;

function delayMs(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });
}

/** Emit growing status intro over SSE (for models that skip content tokens before tool call). */
async function streamSearchStatusIntro(
  send: (obj: Record<string, unknown>) => void,
  fullIntro: string,
  alreadyStreamed: string,
  signal: AbortSignal
): Promise<void> {
  const intro = fullIntro.trim();
  if (!intro || signal.aborted) return;
  const startLen = alreadyStreamed.trim().length;
  if (startLen >= intro.length) {
    send({ type: "search", status: "running", intro });
    return;
  }
  for (let i = Math.max(startLen + 1, 1); i <= intro.length; i++) {
    if (signal.aborted) return;
    send({ type: "search", status: "running", intro: intro.slice(0, i) });
    await delayMs(STATUS_INTRO_STREAM_CHAR_MS, signal);
  }
}

function emitSearchStatusIntroDelta(
  send: (obj: Record<string, unknown>) => void,
  intro: string
): void {
  const trimmed = intro.trim();
  if (!trimmed) return;
  send({ type: "search", status: "running", intro: trimmed });
}

/** Keep SSE/registry alive during long web-search orchestration (no token deltas). */
function startWebSearchHeartbeat(
  send: (obj: Record<string, unknown>) => void,
  intro?: string
): () => void {
  const pulse = () => {
    send({
      type: "search",
      status: "running",
      ...(intro?.trim() ? { intro: intro.trim() } : {}),
    });
  };
  pulse();
  const timer = setInterval(pulse, WEB_SEARCH_HEARTBEAT_MS);
  return () => clearInterval(timer);
}

async function clearStaleStreamingFlag(
  assistantMessageId: string,
  opts?: { interrupted?: boolean }
) {
  try {
    const row = await prisma.message.findUnique({
      where: { id: assistantMessageId },
      select: { responseMeta: true },
    });
    if (!row?.responseMeta?.trim()) return;
    let meta: Record<string, unknown>;
    try {
      meta = JSON.parse(row.responseMeta) as Record<string, unknown>;
    } catch {
      return;
    }
    if (meta.streaming !== true) return;
    await prisma.message.update({
      where: { id: assistantMessageId },
      data: {
        responseMeta: JSON.stringify({
          ...meta,
          streaming: false,
          ...(opts?.interrupted ? { streamInterrupted: true } : {}),
        }),
      },
    });
  } catch {
    /* ignore */
  }
}

async function runNormalChatStreamGeneration(opts: {
  chatId: string;
  assistantMessageId: string;
  userMessageId: string | null;
  regenerate: boolean;
  userExcerptForTitle: string;
  baseUrl: string;
  modelTrim: string;
  appCfg: import("@prisma/client").AppConfig;
  fullUser: import("@prisma/client").User;
  manualSearch: boolean;
  detailedManualSearch: boolean;
  regenerateForceThinking: boolean;
  autoSearchEligible: boolean;
  autoSearchFrequency: WebSearchFrequency;
  lastUserPlainText: string;
  ollamaMessages: OllamaChatMessage[];
  signal: AbortSignal;
}) {
  const {
    chatId,
    assistantMessageId,
    userMessageId,
    regenerate,
    userExcerptForTitle,
    baseUrl,
    modelTrim,
    appCfg,
    manualSearch,
    detailedManualSearch,
    regenerateForceThinking,
    autoSearchEligible,
    autoSearchFrequency,
    lastUserPlainText,
    signal,
    fullUser,
  } = opts;
  let messagesForOllama = opts.ollamaMessages;
  const ollamaKeepAlive = ollamaKeepAliveFromAppConfigMinutes(appCfg.ollamaModelKeepAliveMinutes);
  const chatTemperature = userCreativityTemperature(fullUser);
  const memoriesUsedForTurn = await userHadMemoriesInjected(fullUser.id);

  const send = (obj: Record<string, unknown>) => emitStreamEvent(chatId, obj);

  let accumulated = "";
  let thinkingAccum = "";
  let thinkingBeforeSearchSnap: string | null = null;
  /** Post-search reasoning for meta + client rehydrate (monotonic across continuation round). */
  let postSearchThinkingForMeta = "";
  let lastStats: OllamaStreamDoneStats = {};
  let lastPartialPersist = 0;
  let webSearchPersist: {
    queries: string[];
    siteCount: number;
    error?: string;
    mode?: "detailed";
    rounds?: import("@/lib/detailed-web-search").DetailedSearchRound[];
  } | null = null;

  const repetitionEnabled = appCfg.repetitionLoopProtectionEnabled !== false;
  let thinkRep = new StreamRepetitionDetector();
  let contentRep = new StreamRepetitionDetector();
  let lastThinkTailAt = 0;
  let lastContentTailAt = 0;
  let streamHaltReason: null | "repetition" = null;

  function freezeThinkingBeforeSearch() {
    if (!thinkingBeforeSearchSnap?.trim() && thinkingAccum.trim()) {
      thinkingBeforeSearchSnap = thinkingAccum;
    }
  }

  function haltForRepetition(channel: "thinking" | "content") {
    if (streamHaltReason) return;
    streamHaltReason = "repetition";
    send({
      type: "notice",
      code: "repetition_loop",
      message:
        "This response was stopped automatically because the model appeared to be stuck repeating itself. You can edit your message or try again.",
    });
    console.warn("[chat-stream] repetition loop halted", {
      chatId,
      channel,
      assistantMessageId,
    });
    try {
      getActiveStream(chatId)?.abort.abort();
    } catch {
      /* ignore */
    }
  }

  async function persistPartial() {
    const now = Date.now();
    if (now - lastPartialPersist < PARTIAL_CHAT_PERSIST_MS) return;
    lastPartialPersist = now;
    if (!accumulated.trim() && !thinkingAccum.trim()) return;
    try {
      await prisma.message.update({
        where: { id: assistantMessageId },
        data: {
          content: accumulated,
          thinking: thinkingAccum.trim() ? thinkingAccum : null,
          responseMeta: JSON.stringify({
            ...lastStats,
            model: modelTrim,
            streaming: true,
            ...(thinkingBeforeSearchSnap?.trim()
              ? { thinkingBeforeSearch: thinkingBeforeSearchSnap.trim() }
              : {}),
            ...(postSearchThinkingForMeta.trim()
              ? { thinkingAfterSearch: postSearchThinkingForMeta.trim() }
              : {}),
            ...(webSearchPersist ? { webSearch: webSearchPersist } : {}),
          }),
        },
      });
    } catch {
      /* ignore */
    }
  }

  let generationFinalized = false;

  try {
    send({
      type: "start",
      userMessageId,
      regenerate,
      assistantMessageId,
    });

    const chatCalibrationUiShown = await needsCalibration(modelTrim, baseUrl);
    if (chatCalibrationUiShown) {
      send({
        type: "calibration",
        phase: "running",
        message: CALIBRATION_SSE_MESSAGE,
      });
    }
    try {
      await ensureUiModelCalibratedIfNeeded({
        baseUrl,
        modelName: modelTrim,
        signal,
        keepAlive: ollamaKeepAlive,
        onProgress: (p) => {
          send({ type: "calibration", phase: "running", message: p.message });
        },
      });
    } catch (e) {
      console.warn("[model-calibration] ensure failed", e);
    }
    const numCtx = await resolveNumCtxForUi({ appCfg, baseUrl, modelName: modelTrim });
    if (chatCalibrationUiShown) {
      send({ type: "calibration", phase: "complete" });
    }

    const modelCaps = await fetchOllamaModelShowCapabilitiesCached(baseUrl, modelTrim);
    const supportsTools = modelSupportsTools(modelCaps);
    const webSearchToolEnabled = resolveWebSearchToolEnabled({
      appCfg,
      manualSearch,
      autoSearchEligible,
      modelSupportsTools: supportsTools,
    });

    if (manualSearch && !detailedManualSearch && appCfg.webSearchEnabled) {
      freezeThinkingBeforeSearch();
      send({ type: "search", status: "running" });
      try {
        const orch = await runWebSearchForMessage(
          appCfg,
          baseUrl,
          modelTrim,
          lastUserPlainText,
          messagesForOllama,
          numCtx,
          fullUser.searchResultsAmount
        );
        webSearchPersist = {
          queries: orch.queries,
          siteCount: orch.outcome.uniqueHosts,
          ...(orch.outcome.error ? { error: orch.outcome.error } : {}),
        };
        send({
          type: "search",
          status: "queries",
          queries: orch.queries,
        });
        send({
          type: "search",
          status: "complete",
          queries: orch.queries,
          siteCount: orch.outcome.uniqueHosts,
          ...(orch.outcome.error ? { error: orch.outcome.error } : {}),
        });
        messagesForOllama = injectWebSearchSystem(messagesForOllama, orch.contextSystemMessage);
      } catch (e) {
        const errMsg = e instanceof Error ? e.message : "Web search failed";
        webSearchPersist = { queries: [], siteCount: 0, error: errMsg };
        send({
          type: "search",
          status: "complete",
          queries: [],
          siteCount: 0,
          error: errMsg,
        });
      }
    } else if (detailedManualSearch && appCfg.webSearchEnabled) {
      freezeThinkingBeforeSearch();
      const stopHeartbeat = startWebSearchHeartbeat(send, "");
      try {
        const detailed = await runDetailedWebSearchForMessage(
          appCfg,
          baseUrl,
          modelTrim,
          lastUserPlainText,
          messagesForOllama,
          numCtx,
          (ev) => {
            send({
              type: "search",
              status: ev.status,
              mode: ev.mode,
              rounds: ev.rounds,
              ...(ev.activeRound != null ? { activeRound: ev.activeRound } : {}),
              ...(ev.queries?.length ? { queries: ev.queries } : {}),
              ...(ev.siteCount != null ? { siteCount: ev.siteCount } : {}),
              ...(ev.error ? { error: ev.error } : {}),
              ...(ev.activity ? { activity: ev.activity } : {}),
            });
          },
          fullUser.searchResultsAmount
        );
        webSearchPersist = {
          mode: "detailed",
          rounds: detailed.rounds,
          queries: detailed.queries,
          siteCount: detailed.siteCount,
          ...(detailed.error ? { error: detailed.error } : {}),
        };
        messagesForOllama = injectWebSearchSystem(
          messagesForOllama,
          detailed.contextSystemMessage
        );
      } catch (e) {
        const errMsg = e instanceof Error ? e.message : "Detailed web search failed";
        webSearchPersist = {
          mode: "detailed",
          rounds: [],
          queries: [],
          siteCount: 0,
          error: errMsg,
        };
        send({
          type: "search",
          status: "complete",
          mode: "detailed",
          rounds: [],
          queries: [],
          siteCount: 0,
          error: errMsg,
        });
      } finally {
        stopHeartbeat();
      }
    } else if (webSearchToolEnabled) {
      messagesForOllama = appendWebSearchAddendumToMessages(
        messagesForOllama,
        buildWebSearchSystemAddendum({
          frequency: autoSearchFrequency,
          manual: false,
        })
      );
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
      const msg = e instanceof Error ? e.message : "Ollama could not use the GPU. Recovery failed.";
      await markAssistantStreamFailed(assistantMessageId, modelTrim, msg);
      send({ type: "error", message: msg });
      send({
        type: "done",
        stats: { model: modelTrim, streamFailed: true },
        assistantMessageId,
      });
      finishChatStreamIfActive(chatId, "failed", msg);
      generationFinalized = true;
      return;
    }

    let activeTools: typeof WEB_SEARCH_TOOL[] | undefined = webSearchToolEnabled
      ? [WEB_SEARCH_TOOL]
      : undefined;
    let thinkingStartedAt: number | null = null;
    let thinkingDurationMs: number | null = null;
    let streamError: string | null = null;
    const thinkingRate = new ThinkingRateEstimator();
    let searchRoundDone = false;
    let continueAfterSearch = false;
    /** Temporary UI status only — never persisted in message content. */
    let statusIntro = "";
    /** Longest status intro prefix already sent to the client (for streaming). */
    let statusIntroStreamed = "";
    let isAnswerContinuation = false;

    do {
      continueAfterSearch = false;

      const ollamaRes = await ollamaChatStream(baseUrl, modelTrim, messagesForOllama, {
        keepAlive: ollamaKeepAlive,
        signal,
        ollamaOptions: { num_ctx: numCtx, temperature: chatTemperature },
        tools: activeTools,
        think: regenerateForceThinking && !isAnswerContinuation ? true : undefined,
      });

      if (!ollamaRes.ok) {
        const errText = await ollamaRes.text().catch(() => "");
        const msg = `Ollama request failed: ${errText || ollamaRes.statusText}`;
        console.warn("[ollama] chat request failed", {
          status: ollamaRes.status,
          preview: errText.slice(0, 500),
        });
        await markAssistantStreamFailed(assistantMessageId, modelTrim, msg);
        send({ type: "error", message: msg });
        send({
          type: "done",
          stats: { model: modelTrim, streamFailed: true },
          assistantMessageId,
        });
        finishChatStreamIfActive(chatId, "failed", msg);
        generationFinalized = true;
        return;
      }

      if (!ollamaRes.body) {
        const msg = "Empty stream from Ollama";
        await markAssistantStreamFailed(assistantMessageId, modelTrim, msg);
        send({ type: "error", message: msg });
        send({
          type: "done",
          stats: { model: modelTrim, streamFailed: true },
          assistantMessageId,
        });
        finishChatStreamIfActive(chatId, "failed", msg);
        generationFinalized = true;
        return;
      }

      const thinkingAtRoundStart = thinkingAccum;
      const preSearchThinkingEnd = isAnswerContinuation ? thinkingAtRoundStart : "";
      /** Post-search reasoning extracted from `content` during the continuation round. */
      let postSearchContentReasoning = "";
      function growPostSearchThinking(candidate: string, thinkingTokensPerSec: number | null = null) {
        const c = candidate.trim();
        if (!c) return;
        if (!postSearchThinkingForMeta) {
          postSearchThinkingForMeta = c;
        } else if (c.startsWith(postSearchThinkingForMeta)) {
          postSearchThinkingForMeta = c;
        } else if (
          !postSearchThinkingForMeta.startsWith(c) &&
          !postSearchThinkingForMeta.includes(c)
        ) {
          postSearchThinkingForMeta = `${postSearchThinkingForMeta}\n\n${c}`;
        }
        thinkingAccum = mergePreAndPostSearchThinking(preSearchThinkingEnd, postSearchThinkingForMeta);
        send({
          type: "thinking",
          fullThinking: thinkingAccum,
          thinkingTokensPerSec,
        });
        void persistPartial();
      }

      const round = await consumeOllamaChatStream(ollamaRes.body, {
        signal,
        mergeStreamField,
        repetitionEnabled,
        thinkRep,
        contentRep,
        onRepetitionHalt: haltForRepetition,
        detectTailTripletRepeat,
        repetitionTailCheckInterval: REPETITION_TAIL_CHECK_INTERVAL,
        thinkingRate,
        onThinkingDelta: (fullThinking, thinkingTokensPerSec) => {
          if (isAnswerContinuation) {
            let postSearch = fullThinking.trim();
            const fromContent = postSearchContentReasoning.trim();
            if (fromContent) {
              if (!postSearch) postSearch = fromContent;
              else if (fromContent.includes(postSearch)) postSearch = fromContent;
              else if (!postSearch.includes(fromContent)) postSearch = `${postSearch}\n\n${fromContent}`;
            }
            if (!postSearch) return;
            growPostSearchThinking(postSearch, thinkingTokensPerSec);
            return;
          } else {
            thinkingAccum = thinkingAtRoundStart
              ? mergeStreamField(thinkingAtRoundStart, fullThinking)
              : fullThinking;
          }
          const hadNoThinking = !thinkingAtRoundStart.trim() && thinkingStartedAt === null;
          if (hadNoThinking && thinkingAccum.trim()) {
            thinkingStartedAt = Date.now();
          }
          send({
            type: "thinking",
            fullThinking: thinkingAccum,
            thinkingTokensPerSec,
          });
          void persistPartial();
        },
        onContentDelta: (fullContent) => {
          const preSearchToolRound =
            !isAnswerContinuation && webSearchToolEnabled && !searchRoundDone;

          if (preSearchToolRound && shouldTreatContentAsPreSearchStatus(fullContent)) {
            if (isInternalPlanningContent(fullContent)) {
              thinkingAccum = mergeStreamField(thinkingAccum, fullContent);
              send({
                type: "thinking",
                fullThinking: thinkingAccum,
                thinkingTokensPerSec: null,
              });
              void persistPartial();
              return;
            }
            const { intro, planning } = splitIntroFromPreSearchContent(fullContent);
            if (
              intro &&
              isIntroLikePrefix(intro) &&
              intro.trim().length > statusIntroStreamed.trim().length
            ) {
              statusIntro = intro.trim();
              statusIntroStreamed = statusIntro;
              emitSearchStatusIntroDelta(send, statusIntro);
            }
            if (planning) {
              thinkingAccum = mergeStreamField(thinkingAccum, planning);
              send({
                type: "thinking",
                fullThinking: thinkingAccum,
                thinkingTokensPerSec: null,
              });
            }
            void persistPartial();
            return;
          }

          if (isAnswerContinuation) {
            postSearchContentReasoning = extractPostSearchReasoningFromContent(fullContent);
            if (postSearchContentReasoning) {
              growPostSearchThinking(postSearchContentReasoning);
            }
            const answer = extractFinalAnswer(fullContent, statusIntro);
            const suppressPartialAnswer =
              Boolean(postSearchContentReasoning) && !hasSubstantiveAnswerContent(answer);
            if (answer && !suppressPartialAnswer) {
              accumulated = answer;
              send({ type: "delta", fullContent: answer });
            }
            void persistPartial();
            return;
          }

          if (thinkingStartedAt !== null && thinkingDurationMs === null) {
            thinkingDurationMs = Date.now() - thinkingStartedAt;
          }
          accumulated = accumulated
            ? mergeStreamField(accumulated, fullContent)
            : fullContent;
          send({ type: "delta", fullContent: accumulated });
          void persistPartial();
        },
      });

      if (isAnswerContinuation) {
        const contentReasoning = extractPostSearchReasoningFromContent(round.content);
        let postSearch = round.thinking.trim();
        if (contentReasoning) {
          if (!postSearch) postSearch = contentReasoning;
          else if (contentReasoning.includes(postSearch)) postSearch = contentReasoning;
          else if (!postSearch.includes(contentReasoning)) {
            postSearch = `${postSearch}\n\n${contentReasoning}`;
          }
        }
        if (postSearch) {
          growPostSearchThinking(postSearch);
        }
        const finalized = finalizeWebSearchAnswer(
          round.content,
          round.thinking,
          statusIntro
        );
        const fromStream = extractFinalAnswer(accumulated, statusIntro);
        const best = finalized || fromStream;
        if (best && best.trim() !== accumulated.trim()) {
          accumulated = best.trim();
          send({ type: "delta", fullContent: accumulated });
        }
      }

      void persistPartial();
      lastStats = { ...lastStats, ...round.stats };
      if (round.streamError) streamError = round.streamError;

      if (
        thinkingStartedAt !== null &&
        thinkingDurationMs === null &&
        thinkingAccum.trim()
      ) {
        thinkingDurationMs = Date.now() - thinkingStartedAt;
      }

      if (streamHaltReason || round.halted || streamError) break;

      if (
        !isAnswerContinuation &&
        !searchRoundDone &&
        !hasWebSearchToolCall(round.toolCalls) &&
        !accumulated.trim()
      ) {
        const fromContent = round.content.trim();
        const fromThinking = fromContent
          ? ""
          : extractAnswerFromThinkingStrict(round.thinking);
        const answer = fromContent || fromThinking;
        if (answer) {
          accumulated = answer;
          send({ type: "delta", fullContent: accumulated });
        }
      }

      if (
        !searchRoundDone &&
        webSearchToolEnabled &&
        hasWebSearchToolCall(round.toolCalls)
      ) {
        searchRoundDone = true;
        const webCall = firstWebSearchToolCall(round.toolCalls);
        const toolCallsForHistory = webCall ? [webCall] : round.toolCalls;
        const { planning: preSearchPlanning } = splitIntroFromPreSearchContent(round.content);
        if (preSearchPlanning) {
          thinkingAccum = mergeStreamField(thinkingAccum, preSearchPlanning);
          send({
            type: "thinking",
            fullThinking: thinkingAccum,
            thinkingTokensPerSec: null,
          });
        }
        statusIntro = resolveIntroBeforeWebSearch(
          round.content,
          round.toolCalls,
          lastUserPlainText
        );
        accumulated = "";
        send({ type: "delta", fullContent: "" });
        if (statusIntro.trim()) {
          await streamSearchStatusIntro(
            send,
            statusIntro,
            statusIntroStreamed,
            signal
          );
          statusIntroStreamed = statusIntro.trim();
        } else {
          emitSearchStatusIntroDelta(send, statusIntro);
        }
        freezeThinkingBeforeSearch();
        const stopHeartbeat = startWebSearchHeartbeat(send, statusIntro);

        const assistantTurn: OllamaChatMessage = {
          role: "assistant",
          content: statusIntro || round.content,
          ...(round.thinking.trim() ? { thinking: round.thinking } : {}),
          tool_calls: toolCallsForHistory,
        };
        messagesForOllama = [...messagesForOllama, assistantTurn];
        try {
          const orch = await runWebSearchForMessage(
            appCfg,
            baseUrl,
            modelTrim,
            lastUserPlainText,
            messagesForOllama,
            numCtx,
            fullUser.searchResultsAmount
          );
          webSearchPersist = {
            queries: orch.queries,
            siteCount: orch.outcome.uniqueHosts,
            ...(orch.outcome.error ? { error: orch.outcome.error } : {}),
          };
          send({
            type: "search",
            status: "queries",
            queries: orch.queries,
          });
          send({
            type: "search",
            status: "complete",
            queries: orch.queries,
            siteCount: orch.outcome.uniqueHosts,
            ...(orch.outcome.error ? { error: orch.outcome.error } : {}),
          });
          messagesForOllama = [
            ...messagesForOllama,
            {
              role: "tool",
              tool_name: "web_search",
              content: orch.contextSystemMessage,
            },
          ];
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : "Web search failed";
          webSearchPersist = { queries: [], siteCount: 0, error: errMsg };
          send({
            type: "search",
            status: "complete",
            queries: [],
            siteCount: 0,
            error: errMsg,
          });
          messagesForOllama = [
            ...messagesForOllama,
            {
              role: "tool",
              tool_name: "web_search",
              content: `Web search failed: ${errMsg}`,
            },
          ];
        } finally {
          stopHeartbeat();
        }
        send({ type: "notice", code: "web_search_continue", message: "" });
        messagesForOllama = appendWebSearchAddendumToMessages(
          messagesForOllama,
          buildWebSearchFollowUpAddendum()
        );
        activeTools = undefined;
        contentRep = new StreamRepetitionDetector();
        thinkRep = new StreamRepetitionDetector();
        isAnswerContinuation = true;
        continueAfterSearch = true;
      }
    } while (continueAfterSearch && !streamHaltReason && !streamError);

    if (searchRoundDone && !accumulated.trim()) {
      const fallbackMessages = appendWebSearchAddendumToMessages(
        messagesForOllama,
        buildWebSearchAnswerFallbackPrompt()
      );
      const retry = await ollamaChatOnce(baseUrl, modelTrim, fallbackMessages, {
        keepAlive: ollamaKeepAlive,
        signal,
        ollamaOptions: { num_ctx: numCtx },
        numPredict: 1024,
      });
      const answer = finalizeWebSearchAnswer(
        retry.content,
        retry.thinking,
        statusIntro
      );
      if (answer) {
        accumulated = answer;
        send({ type: "delta", fullContent: accumulated });
        void persistPartial();
      }
    }

    if (accumulated.trim()) {
      const cleaned = extractFinalAnswer(accumulated, statusIntro);
      if (cleaned && cleaned !== accumulated.trim()) {
        accumulated = cleaned;
      }
    }

    const stoppedByUser = signal.aborted && streamHaltReason !== "repetition";

    async function persistAssistantFinal() {
      if (!accumulated.trim() && !thinkingAccum.trim()) {
        await prisma.message.delete({ where: { id: assistantMessageId } }).catch(() => {});
        send({
          type: "done",
          stats: { model: modelTrim },
          assistantMessageId,
        });
        return;
      }

      if (
        thinkingStartedAt !== null &&
        thinkingDurationMs === null &&
        thinkingAccum.trim()
      ) {
        thinkingDurationMs = Date.now() - thinkingStartedAt;
      }

      if (!postSearchThinkingForMeta.trim()) {
        if (thinkingBeforeSearchSnap?.trim() && thinkingAccum.trim()) {
          postSearchThinkingForMeta = resolvePostSearchThinkingText(
            thinkingAccum,
            thinkingBeforeSearchSnap,
            null,
            true
          );
        }
        if (!postSearchThinkingForMeta.trim()) {
          const job = getLiveJobSnapshot(chatId);
          if (job?.fullThinking.trim()) {
            postSearchThinkingForMeta = resolvePostSearchThinkingText(
              job.fullThinking,
              job.thinkingBeforeSearch ?? thinkingBeforeSearchSnap,
              null,
              true
            );
          }
        }
      }
      if (postSearchThinkingForMeta.trim() && thinkingBeforeSearchSnap?.trim()) {
        thinkingAccum = mergePreAndPostSearchThinking(
          thinkingBeforeSearchSnap,
          postSearchThinkingForMeta
        );
      }

      const metaPayload = {
        ...lastStats,
        model: modelTrim,
        streaming: false,
        ...(thinkingBeforeSearchSnap?.trim()
          ? { thinkingBeforeSearch: thinkingBeforeSearchSnap.trim() }
          : {}),
        ...(postSearchThinkingForMeta.trim()
          ? { thinkingAfterSearch: postSearchThinkingForMeta.trim() }
          : {}),
        ...(thinkingAccum.trim() && thinkingDurationMs != null ? { thinkingDurationMs } : {}),
        ...(stoppedByUser ? { stoppedByUser: true } : {}),
        ...(streamHaltReason === "repetition"
          ? { stoppedByRepetition: true, stopReason: "repetition_loop" as const }
          : {}),
        ...(webSearchPersist
          ? {
              webSearch: {
                ...webSearchPersist,
                ...(postSearchThinkingForMeta.trim()
                  ? { postSearchThinking: postSearchThinkingForMeta.trim() }
                  : {}),
              },
            }
          : {}),
        ...(memoriesUsedForTurn && fullUser.memoryShowWhenUsed ? { memoriesUsed: true } : {}),
      };

      await prisma.message.update({
        where: { id: assistantMessageId },
        data: {
          content: accumulated,
          thinking: thinkingAccum.trim() ? thinkingAccum : null,
          responseMeta: JSON.stringify(metaPayload),
        },
      });

      const assistantCountAfter = await prisma.message.count({
        where: { chatId, role: "assistant" },
      });

      let excerptForTitle = userExcerptForTitle.trim();
      if (!excerptForTitle && !regenerate) {
        const lastUser = await prisma.message.findFirst({
          where: { chatId, role: "user" },
          orderBy: { createdAt: "desc" },
          select: { content: true },
        });
        excerptForTitle = lastUser?.content?.trim() ?? "";
      }
      if (!excerptForTitle && accumulated.trim()) {
        excerptForTitle = accumulated.trim().slice(0, 400);
      }

      const shouldAutoTitle = assistantCountAfter === 1 && !regenerate && fullUser.autoTitleChats;

      if (shouldAutoTitle) {
        const baseExcerpt = excerptForTitle.trim() || "Chat";
        const semantic = titleSemanticFallbackFromUserExcerpt(baseExcerpt);
        console.info("[chat-title]", "route_auto_title", {
          chatId,
          assistantCountAfter,
          excerptLen: baseExcerpt.length,
          excerptPreview: baseExcerpt.slice(0, 120),
          semanticShortCircuit: !!semantic,
        });
        let t: string;
        let usedAiSuggestion = false;
        let rawSuggestion: string | null = null;
        if (semantic) {
          t = semantic;
        } else {
          let nextTitle: string | null = null;
          const titleModel = envTitleModelName(modelTrim);
          const titleCalibrationUiShown = await needsCalibration(titleModel, baseUrl);
          if (titleCalibrationUiShown) {
            send({
              type: "calibration",
              phase: "running",
              message: CALIBRATION_SSE_MESSAGE,
            });
          }
          try {
            await ensureUiModelCalibratedIfNeeded({
              baseUrl,
              modelName: titleModel,
              signal,
              keepAlive: ollamaKeepAlive,
            });
            const titleNumCtx = await resolveNumCtxForUi({
              appCfg,
              baseUrl,
              modelName: titleModel,
            });
            nextTitle = await ollamaSuggestChatTitle(
              baseUrl,
              modelTrim,
              baseExcerpt,
              accumulated,
              { numCtx: titleNumCtx, signal, keepAlive: ollamaKeepAlive }
            );
          } catch (e) {
            console.error("[chat-title]", "route_suggest_threw", {
              message: e instanceof Error ? e.message : String(e),
            });
            nextTitle = null;
          } finally {
            if (titleCalibrationUiShown) {
              send({ type: "calibration", phase: "complete" });
            }
          }
          rawSuggestion = nextTitle?.trim() || null;
          const raw = rawSuggestion ?? "";
          if (raw && !isUnusableChatTitle(raw)) {
            t = raw;
            usedAiSuggestion = true;
          } else {
            t =
              titleSemanticFallbackFromUserExcerpt(baseExcerpt) ??
              titleFallbackFromUserExcerpt(baseExcerpt);
          }
        }
        t = t.trim().slice(0, 200) || "New chat";
        console.info("[chat-title]", "route_saved_title", {
          chatId,
          finalTitle: t,
          usedAiSuggestion,
          rawSuggestion: usedAiSuggestion ? rawSuggestion : null,
        });
        await prisma.chat.update({
          where: { id: chatId },
          data: { title: t, updatedAt: new Date() },
        });
        send({ type: "title", title: t });
      } else {
        console.info("[chat-title]", "route_skip_auto_title", {
          chatId,
          assistantCountAfter,
          regenerate,
        });
        await prisma.chat.update({
          where: { id: chatId },
          data: { updatedAt: new Date() },
        });
      }

      send({ type: "done", stats: metaPayload, assistantMessageId });
      generationFinalized = true;
    }

    if (streamError) {
      send({ type: "error", message: streamError });
      await persistAssistantFinal();
      finishChatStreamIfActive(chatId, "failed", streamError);
    } else {
      await persistAssistantFinal();
      finishChatStreamIfActive(chatId, "completed");
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Stream error";
    await markAssistantStreamFailed(assistantMessageId, modelTrim, msg);
    generationFinalized = true;
    send({ type: "error", message: msg });
    send({
      type: "done",
      stats: { model: modelTrim, streamFailed: true },
      assistantMessageId,
    });
    finishChatStreamIfActive(chatId, "failed", msg);
  } finally {
    if (!generationFinalized) {
      await clearStaleStreamingFlag(assistantMessageId, { interrupted: true });
      finishChatStreamIfActive(chatId, "failed", "Generation ended before completion");
    }
  }
}

export async function GET(_req: Request, ctx: Ctx) {
  const user = await getSessionUser();
  if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });

  const { id: chatId } = await ctx.params;
  const chat = await prisma.chat.findFirst({
    where: { id: chatId, userId: user.id },
  });
  if (!chat) return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });

  await recoverStaleStreamingMessagesForChat(chatId);

  const messages = await prisma.message.findMany({
    where: { chatId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      role: true,
      content: true,
      thinking: true,
      responseMeta: true,
      attachmentsMeta: true,
      createdAt: true,
    },
  });

  const chatPayload = await serializeChatForClient(chat, user.id);

  return Response.json({
    messages,
    chat: {
      id: chatPayload.id,
      title: chatPayload.title,
      model: chatPayload.model,
      createdAt: chatPayload.createdAt,
      updatedAt: chatPayload.updatedAt,
      projectId: chatPayload.projectId,
      project: chatPayload.project,
    },
    streamActive: hasActiveStream(chatId),
    liveJob: getLiveJobSnapshot(chatId),
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const user = await getSessionUser();
  if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });

  const { id: chatId } = await ctx.params;
  const chat = await prisma.chat.findFirst({
    where: { id: chatId, userId: user.id },
  });
  if (!chat) return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });

  if (!chat.model?.trim()) {
    return new Response(JSON.stringify({ error: "Select a model before sending." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (hasActiveStream(chatId)) {
    return streamConflictResponse();
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400 });
  }

  const parsed = postSchema.safeParse(json);
  if (!parsed.success) {
    const iss = parsed.error.issues[0];
    const detail = iss
      ? `${iss.path.length ? iss.path.join(".") : "request"}: ${iss.message}`
      : "Invalid message";
    return new Response(JSON.stringify({ error: "Invalid request", detail }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const regenerateId = parsed.data.regenerateAssistantId?.trim() ?? "";
  const regStyle = parsed.data.regenerateStyle ?? "retry";
  const regInstruction = parsed.data.regenerateInstruction?.trim() ?? "";
  const regForceThinking = parsed.data.regenerateForceThinking === true;

  if (regenerateId && (parsed.data.content.trim() || (parsed.data.attachments?.length ?? 0) > 0)) {
    return new Response(JSON.stringify({ error: "Regenerate cannot include a new message body" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (parsed.data.deepResearchExecute === true) {
    if (regenerateId) {
      return new Response(JSON.stringify({ error: "Invalid request" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    if ((parsed.data.attachments?.length ?? 0) > 0) {
      return new Response(
        JSON.stringify({ error: "Attachments are not supported when starting research." }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }
    const planId = parsed.data.planAssistantMessageId?.trim() ?? "";
    const planSteps = parsed.data.planSteps ?? [];
    if (!planId || planSteps.length === 0) {
      return new Response(JSON.stringify({ error: "Missing plan message or steps." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    const appCfgExec = await getOrCreateAppConfig();
    const execOllamaKeepAlive = ollamaKeepAliveFromAppConfigMinutes(appCfgExec.ollamaModelKeepAliveMinutes);
    if (!appCfgExec.webSearchEnabled) {
      return new Response(
        JSON.stringify({
          error:
            "Web search is turned off. An admin can enable it under Admin → Settings → Web Search.",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }
    const planRow = await prisma.message.findFirst({
      where: { id: planId, chatId },
      select: { id: true, role: true, responseMeta: true },
    });
    if (!planRow || planRow.role !== "assistant") {
      return new Response(JSON.stringify({ error: "Plan message not found." }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    const drPhase = parseDeepResearchPhase(planRow.responseMeta);
    if (drPhase !== "awaiting_start") {
      return new Response(
        JSON.stringify({
          error: "Research can only be started while the plan is waiting for confirmation.",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }
    const fullUserExec = await prisma.user.findUnique({ where: { id: user.id } });
    if (!fullUserExec) {
      return new Response(JSON.stringify({ error: "User not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    const baseUrlExec = effectiveOllamaBase(fullUserExec);
    const modelTrimExec = chat.model.trim();
    let previousMeta: Record<string, unknown>;
    try {
      previousMeta = JSON.parse(planRow.responseMeta ?? "{}") as Record<string, unknown>;
    } catch {
      previousMeta = {};
    }
    const execLimit = clampConcurrentStreamsSetting(appCfgExec.maxConcurrentChatStreams);
    const execReg = registerStream(
      {
        chatId,
        kind: "dr_execute",
        model: modelTrimExec,
        assistantMessageId: planId,
      },
      { maxGlobalActive: execLimit }
    );
    if (!execReg.ok) {
      return execReg.reason === "concurrent_limit"
        ? concurrentStreamsLimitResponse()
        : streamConflictResponse();
    }
    const activeExec = getActiveStream(chatId);
    if (!activeExec) return streamConflictResponse();
    void (async () => {
      const numCtxExec = await (async () => {
        const execCalibrationUiShown = await needsCalibration(modelTrimExec, baseUrlExec);
        if (execCalibrationUiShown) {
          emitStreamEvent(chatId, {
            type: "calibration",
            phase: "running",
            message: CALIBRATION_SSE_MESSAGE,
          });
        }
        try {
          await ensureUiModelCalibratedIfNeeded({
            baseUrl: baseUrlExec,
            modelName: modelTrimExec,
            signal: activeExec.abort.signal,
            keepAlive: execOllamaKeepAlive,
            onProgress: (p) => {
              emitStreamEvent(chatId, {
                type: "calibration",
                phase: "running",
                message: p.message,
              });
            },
          });
        } catch (e) {
          console.warn("[model-calibration] dr execute", e);
        } finally {
          if (execCalibrationUiShown) {
            emitStreamEvent(chatId, { type: "calibration", phase: "complete" });
          }
        }
        return resolveNumCtxForUi({
          appCfg: appCfgExec,
          baseUrl: baseUrlExec,
          modelName: modelTrimExec,
        });
      })();
      void runDeepResearchExecute({
        signal: activeExec.abort.signal,
        chatId,
        registryChatId: chatId,
        planAssistantMessageId: planId,
        planSteps,
        baseUrl: baseUrlExec,
        modelTrim: modelTrimExec,
        fullUser: fullUserExec,
        appCfg: appCfgExec,
        previousMeta,
        numCtx: numCtxExec,
      });
    })();
    return createRegistrySseResponse(chatId, req.signal);
  }

  const baseUrl = effectiveOllamaBase(user);
  const modelTrim = chat.model.trim();

  let userMessageId: string | null = null;
  let userExcerptForTitle = "";
  let ollamaMessages: OllamaChatMessage[] = [];
  let lastUserPlainText = "";

  if (regenerateId) {
    const ordered = await prisma.message.findMany({
      where: { chatId },
      orderBy: { createdAt: "asc" },
      select: { id: true, role: true },
    });
    const cut = ordered.findIndex((m) => m.id === regenerateId);
    if (cut < 0 || ordered[cut].role !== "assistant") {
      return new Response(
        JSON.stringify({ error: "Assistant message not found." }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }
    const removeIds = ordered.slice(cut).map((m) => m.id);
    await prisma.message.deleteMany({ where: { id: { in: removeIds } } });
    await prisma.chat.update({
      where: { id: chatId },
      data: { updatedAt: new Date() },
    });
    const history = await prisma.message.findMany({
      where: { chatId },
      orderBy: { createdAt: "asc" },
      select: { role: true, content: true },
    });
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i]?.role === "user") {
        lastUserPlainText = history[i]!.content;
        break;
      }
    }
    ollamaMessages = applyRegenerateStyle(history, regStyle, {
      instruction: regInstruction,
      forceThinking: regForceThinking,
    });
  } else {
    const { content: rawContent, attachments } = parsed.data;
    const { content: userContent, images } = buildUserContentAndImages(rawContent, attachments);

    if (!userContent.trim() && images.length === 0) {
      return new Response(JSON.stringify({ error: "Message is empty" }), { status: 400 });
    }

    const userMsg = await prisma.message.create({
      data: {
        chatId,
        role: "user",
        content: userContent,
        attachmentsMeta: attachmentsMetaJson(attachments),
      },
    });
    userMessageId = userMsg.id;
    userExcerptForTitle = userContent;
    lastUserPlainText = userContent;

    await prisma.chat.update({
      where: { id: chatId },
      data: { updatedAt: new Date() },
    });

    const history = await prisma.message.findMany({
      where: { chatId },
      orderBy: { createdAt: "asc" },
      select: { role: true, content: true },
    });
    ollamaMessages = historyToOllamaMessages(history, images);
  }

  const fullUser = await prisma.user.findUnique({ where: { id: user.id } });
  if (!fullUser) {
    return new Response(JSON.stringify({ error: "User not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  const appCfg = await getOrCreateAppConfig();
  const rawWebSearch = parsed.data.webSearch === true;
  const rawDeepResearch = parsed.data.deepResearch === true;
  if (rawWebSearch && !appCfg.webSearchEnabled) {
    return new Response(
      JSON.stringify({
        error: "Web search is turned off. An admin can enable it under Admin → Settings → Web Search.",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }
  if (rawDeepResearch && !regenerateId && !appCfg.webSearchEnabled) {
    return new Response(
      JSON.stringify({
        error: "Web search is turned off. An admin can enable it under Admin → Settings → Web Search.",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }
  const manualSearch = Boolean(rawWebSearch && !rawDeepResearch);
  const detailedManualSearch = Boolean(
    manualSearch && parsed.data.webSearchMode === "detailed"
  );
  let wantSearch = Boolean(manualSearch && appCfg.webSearchEnabled);
  const wantDrPlan = Boolean(rawDeepResearch && !regenerateId && appCfg.webSearchEnabled);

  const projectWorkspace = await getProjectWorkspaceForUserChat(chatId, user.id);
  ollamaMessages = await prependSystemMessages(fullUser, ollamaMessages, {
    projectWorkspace,
  });

  const autoSearchEligible = Boolean(
    !manualSearch &&
      !regenerateId &&
      !rawDeepResearch &&
      appCfg.webSearchEnabled &&
      fullUser.webSearchAutonomy
  );

  if (wantDrPlan) {
    const planLimit = clampConcurrentStreamsSetting(appCfg.maxConcurrentChatStreams);
    const planReg = registerStream(
      {
        chatId,
        kind: "dr_plan",
        model: modelTrim,
        assistantMessageId: null,
      },
      { maxGlobalActive: planLimit }
    );
    if (!planReg.ok) {
      return planReg.reason === "concurrent_limit"
        ? concurrentStreamsLimitResponse()
        : streamConflictResponse();
    }
    const activePlan = getActiveStream(chatId);
    if (!activePlan) return streamConflictResponse();
    void (async () => {
      const planOllamaKeepAlive = ollamaKeepAliveFromAppConfigMinutes(appCfg.ollamaModelKeepAliveMinutes);
      const titleModel = envTitleModelName(modelTrim);
      const planCalibrationUiShown =
        (await needsCalibration(modelTrim, baseUrl)) ||
        (await needsCalibration(titleModel, baseUrl));
      try {
        if (planCalibrationUiShown) {
          emitStreamEvent(chatId, {
            type: "calibration",
            phase: "running",
            message: CALIBRATION_SSE_MESSAGE,
          });
        }
        await ensureUiModelCalibratedIfNeeded({
          baseUrl,
          modelName: modelTrim,
          signal: activePlan.abort.signal,
          keepAlive: planOllamaKeepAlive,
          onProgress: (p) => {
            emitStreamEvent(chatId, {
              type: "calibration",
              phase: "running",
              message: p.message,
            });
          },
        });
        await ensureUiModelCalibratedIfNeeded({
          baseUrl,
          modelName: titleModel,
          signal: activePlan.abort.signal,
          keepAlive: planOllamaKeepAlive,
        });
      } catch (e) {
        console.warn("[model-calibration] dr plan", e);
      } finally {
        if (planCalibrationUiShown) {
          emitStreamEvent(chatId, { type: "calibration", phase: "complete" });
        }
      }
      const numCtx = await resolveNumCtxForUi({
        appCfg,
        baseUrl,
        modelName: modelTrim,
      });
      const titleNumCtx = await resolveNumCtxForUi({
        appCfg,
        baseUrl,
        modelName: titleModel,
      });
      void runDeepResearchPlan({
        signal: activePlan.abort.signal,
        chatId,
        registryChatId: chatId,
        userMessageId,
        userExcerptForTitle,
        lastUserPlainText,
        ollamaMessages,
        baseUrl,
        modelTrim,
        numCtx,
        titleNumCtx,
        ollamaKeepAlive: planOllamaKeepAlive,
        autoTitleChats: fullUser.autoTitleChats,
      });
    })();
    return createRegistrySseResponse(chatId, req.signal);
  }

  const assistantRow = await prisma.message.create({
    data: {
      chatId,
      role: "assistant",
      content: "",
      thinking: null,
      responseMeta: JSON.stringify({
        streaming: true,
        model: modelTrim,
      }),
    },
  });

  const chatLimit = clampConcurrentStreamsSetting(appCfg.maxConcurrentChatStreams);
  const chatReg = registerStream(
    {
      chatId,
      kind: "chat",
      model: modelTrim,
      assistantMessageId: assistantRow.id,
    },
    { maxGlobalActive: chatLimit }
  );
  if (!chatReg.ok) {
    await prisma.message.delete({ where: { id: assistantRow.id } }).catch(() => {});
    return chatReg.reason === "concurrent_limit"
      ? concurrentStreamsLimitResponse()
      : streamConflictResponse();
  }

  const activeChat = getActiveStream(chatId);
  if (!activeChat) {
    await prisma.message.delete({ where: { id: assistantRow.id } }).catch(() => {});
    return streamConflictResponse();
  }

  void runNormalChatStreamGeneration({
    chatId,
    assistantMessageId: assistantRow.id,
    userMessageId,
    regenerate: Boolean(regenerateId),
    userExcerptForTitle,
    baseUrl,
    modelTrim,
    appCfg,
    fullUser,
    manualSearch: wantSearch,
    detailedManualSearch: Boolean(detailedManualSearch && appCfg.webSearchEnabled),
    regenerateForceThinking: regForceThinking,
    autoSearchEligible,
    autoSearchFrequency: parseWebSearchFrequency(fullUser.webSearchFrequency),
    lastUserPlainText,
    ollamaMessages,
    signal: activeChat.abort.signal,
  });

  return createRegistrySseResponse(chatId, req.signal);
}
