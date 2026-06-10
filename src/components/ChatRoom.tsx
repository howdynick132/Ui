"use client";

import { AiStatusShimmerText } from "@/components/AiStatusScan";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { FileDropZone } from "@/components/FileDropZone";
import {
  effectiveMimeFromParts,
  fileToAttachment,
  filesFromClipboard,
  formatApiError,
  normalizeAttachmentBase64,
  type ApiErrorBody,
  type AttachmentPayload,
  MAX_ATTACHMENT_BYTES,
} from "@/lib/chat-client";
import {
  type ActiveChatStreamSnapshot,
  abortActiveChatStream,
  beginActiveChatStream,
  beginRemoteStreamPlaceholder,
  beginStreamHydratedFromLiveJob,
  CHAT_ENSURE_FRESH_EVENT,
  dispatchChatEnsureFresh,
  endActiveChatStream,
  getActiveChatStreamSnapshot,
  getActiveChatStreamSseConnected,
  isChatStreamActive,
  markActiveChatStreamSseConnected,
  growStreamPostSearchThinkingFromContent,
  growStreamPostSearchThinkingFromFullThinking,
  mergeStreamSearchFromSse,
  patchActiveChatStream,
  resolvePostSearchThinkingFromSnapshot,
  replaceActiveChatStreamAbort,
  reattachActiveChatStream,
  useActiveChatStreamSnapshot,
} from "@/lib/active-chat-stream-store";
import type { LiveJobSnapshot } from "@/lib/stream-registry";
import {
  consumeChatMessageSse,
  type ChatSseHandlers,
  type ChatSseNoticePayload,
  type ChatSseSearchPayload,
  type ChatSseStartDetail,
} from "@/lib/chat-sse";
import { mergeDeepResearchSseIntoState } from "@/lib/deep-research-stream-merge";
import { DeepResearchPanel } from "@/components/DeepResearchPanel";
import type { DeepResearchPlanItem } from "@/lib/deep-research-types";
import { useComposerLayoutResetter } from "@/lib/chat-composer-autosize";
import { takePendingFirstSend } from "@/lib/pending-first-send";
import { useThreadOverlapProbe } from "@/lib/use-thread-overlap-probe";
import { ChatComposerSection } from "@/components/chat/ChatComposerSection";
import { MemoryComposerPrompt } from "@/components/chat/MemoryComposerPrompt";
import {
  ChatMessageRow,
  LiveSearchPanel,
  resolveLiveThinkingSegments,
  ThinkingDetailsBlock,
  type RegenerateOptions,
} from "@/components/chat/ChatMessageRow";
import { growThinkingSegment } from "@/lib/thinking-segments";
import {
  hasSubstantiveAnswerContent,
} from "@/lib/web-search-tool";
import { LazyChatMarkdown } from "@/components/chat/LazyChatMarkdown";
import { UserMessageBubble } from "@/components/UserMessageBubble";
import { parseAttachmentsMeta } from "@/lib/attachment-display";
import {
  ChatTopMeasureShell,
} from "@/components/ChatTopChrome";
import { MobileNavMenuButton } from "@/components/MobileNavMenuButton";
import { ModelPicker, type ModelRow } from "@/components/ModelPicker";
import { AlertModal, ConfirmModal } from "@/components/UiModal";
import { readResponseJson } from "@/lib/read-response-json";
import { resolvePickedModelName } from "@/lib/resolve-picked-model-name";
import { useUserSettingsContext } from "@/contexts/user-settings-context";
import { notifyReplyFinished } from "@/lib/notification-service";
import { requestMemoryExtractionAfterReply } from "@/lib/request-memory-extraction";

type Msg = {
  id: string;
  role: string;
  content: string;
  thinking?: string | null;
  responseMeta?: string | null;
  attachmentsMeta?: string | null;
  createdAt: string;
};

type PendingFile = { id: string; file: File };

type PostSearchThinkingBridge = {
  post?: string;
  before?: string;
  durationMs?: number | null;
};

function parseMsgResponseMeta(raw: string | null | undefined): Record<string, unknown> {
  if (!raw?.trim()) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function mergePostSearchBridgeIntoMessage(
  m: Msg,
  bridge: PostSearchThinkingBridge | undefined
): Msg {
  if (!bridge?.post?.trim() && !bridge?.before?.trim() && bridge?.durationMs == null) return m;
  const meta = parseMsgResponseMeta(m.responseMeta);
  const next = { ...meta };
  let changed = false;
  const bridgedPost = bridge?.post?.trim() ?? "";
  const existingPost = String(meta.thinkingAfterSearch ?? "").trim();
  if (bridgedPost && bridgedPost.length > existingPost.length) {
    next.thinkingAfterSearch = bridgedPost;
    changed = true;
  }
  if (bridge?.before?.trim() && !String(next.thinkingBeforeSearch ?? "").trim()) {
    next.thinkingBeforeSearch = bridge.before.trim();
    changed = true;
  }
  if (
    bridge?.durationMs != null &&
    Number.isFinite(bridge.durationMs) &&
    typeof next.postSearchThinkingDurationMs !== "number"
  ) {
    next.postSearchThinkingDurationMs = bridge.durationMs;
    changed = true;
  }
  if (!changed) return m;
  return { ...m, responseMeta: JSON.stringify(next) };
}

function mergePostSearchBridgeIntoMessages(
  messages: Msg[],
  bridgeByMessageId: Map<string, PostSearchThinkingBridge>
): Msg[] {
  if (bridgeByMessageId.size === 0) return messages;
  return messages.map((m) => {
    const bridge = bridgeByMessageId.get(m.id);
    if (!bridge) return m;
    const merged = mergePostSearchBridgeIntoMessage(m, bridge);
    const meta = parseMsgResponseMeta(merged.responseMeta);
    const savedPost = String(meta.thinkingAfterSearch ?? "").trim();
    const bridgedPost = bridge.post?.trim() ?? "";
    if (savedPost && (!bridgedPost || savedPost.length >= bridgedPost.length)) {
      bridgeByMessageId.delete(m.id);
    }
    return merged;
  });
}

/** Must be this close to the bottom (px) to auto-follow — smaller = easier to "break free" by scrolling up. */
const CHAT_STICK_BOTTOM_PX = 32;
/** Show jump-to-bottom when farther than this from the end (slightly above stick zone for hysteresis). */
const CHAT_JUMP_SHOW_PX = 56;
/** Throttle smooth auto-scroll so token bursts feel softer than instant jumps. */
const CHAT_SCROLL_SMOOTH_MS = 100;
/** Extra padding under the message column while streaming so the last line sits above the composer. */
const CHAT_STREAMING_THREAD_PB_CLASS = "pb-28";

const REPETITION_LOOP_FALLBACK_MESSAGE =
  "This response was stopped automatically because the model appeared to be stuck repeating itself. You can edit your message or try again.";

function parseResponseMeta(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw?.trim()) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function patchSearchFromSse(
  chatId: string,
  p: ChatSseSearchPayload,
  setStreamSearchDetailsOpen: (open: boolean) => void,
  hooks?: { onSearchRunning?: () => void; onSearchComplete?: () => void }
) {
  const snap = getActiveChatStreamSnapshot(chatId);
  const merged = mergeStreamSearchFromSse(snap?.streamSearch ?? null, p);

  if (p.status === "running") {
    patchActiveChatStream(chatId, {
      bootingModel: false,
      streamCalibrationMessage: null,
      ...(merged ? { streamSearch: merged } : {}),
      ...(p.intro ? { streamSearchIntro: p.intro } : {}),
      ...(snap && !snap.streamThinkingBeforeSearch && snap.streamThinking.trim()
        ? { streamThinkingBeforeSearch: snap.streamThinking }
        : {}),
    });
    hooks?.onSearchRunning?.();
  }
  if ((p.status === "round" || p.status === "queries") && merged) {
    patchActiveChatStream(chatId, {
      bootingModel: false,
      streamCalibrationMessage: null,
      streamSearch: merged,
    });
  }
  if (p.status === "complete" && merged?.status === "complete") {
    patchActiveChatStream(chatId, {
      streamSearch: merged,
      ...(snap?.streamSearchIntro ? { streamSearchIntro: snap.streamSearchIntro } : {}),
    });
    hooks?.onSearchComplete?.();
  }
}

function resetStreamThinkingFreezeRefs(refs: {
  wallClockStart: { current: number | null };
  preSearchFrozen: { current: number | null };
  postSearchFrozen: { current: number | null };
  postSearchWallClockStart: { current: number | null };
}) {
  refs.wallClockStart.current = null;
  refs.preSearchFrozen.current = null;
  refs.postSearchFrozen.current = null;
  refs.postSearchWallClockStart.current = null;
}

function freezePreSearchThinkingMs(refs: {
  wallClockStart: { current: number | null };
  preSearchFrozen: { current: number | null };
}) {
  if (refs.preSearchFrozen.current !== null) return;
  const start = refs.wallClockStart.current;
  if (start === null) return;
  refs.preSearchFrozen.current = Date.now() - start;
}

function freezePostSearchThinkingOnAnswer(
  chatId: string,
  full: string,
  refs: {
    postSearchFrozen: { current: number | null };
    postSearchWallClockStart: { current: number | null };
  }
) {
  const snap = getActiveChatStreamSnapshot(chatId);
  if (!snap?.streamSearch) return;
  const intro = snap.streamSearchIntro?.trim() ?? "";
  const bodyAfterIntro =
    intro && full.startsWith(intro) ? full.slice(intro.length).trimStart() : full.trim();
  if (!bodyAfterIntro || refs.postSearchFrozen.current !== null) return;
  const start = refs.postSearchWallClockStart.current;
  refs.postSearchFrozen.current = start !== null ? Date.now() - start : 0;
}

function handleStreamDeltaThinkingFreeze(
  chatId: string,
  full: string,
  refs: {
    wallClockStart: { current: number | null };
    preSearchFrozen: { current: number | null };
    postSearchFrozen: { current: number | null };
    postSearchWallClockStart: { current: number | null };
  }
) {
  if (!full.trim()) return;
  freezePreSearchThinkingMs(refs);
  freezePostSearchThinkingOnAnswer(chatId, full, refs);
}

function readStreamInterrupted(meta: Record<string, unknown> | null): boolean {
  return meta?.streamInterrupted === true;
}

function patchStreamThinking(
  chatId: string,
  full: string,
  meta?: { thinkingTokensPerSec?: number }
) {
  const patch: Partial<ActiveChatStreamSnapshot> = {
    bootingModel: false,
    streamCalibrationMessage: null,
    streamThinking: full,
  };
  if (
    typeof meta?.thinkingTokensPerSec === "number" &&
    Number.isFinite(meta.thinkingTokensPerSec)
  ) {
    patch.streamThinkingTokensPerSec = meta.thinkingTokensPerSec;
  }
  patchActiveChatStream(chatId, patch);
  growStreamPostSearchThinkingFromFullThinking(chatId, full);
}

function applyStreamTextDelta(
  chatId: string,
  full: string,
  freezeRefs: {
    wallClockStart: { current: number | null };
    preSearchFrozen: { current: number | null };
    postSearchFrozen: { current: number | null };
    postSearchWallClockStart: { current: number | null };
  }
) {
  handleStreamDeltaThinkingFreeze(chatId, full, freezeRefs);
  growStreamPostSearchThinkingFromContent(chatId, full);
  patchActiveChatStream(chatId, {
    bootingModel: false,
    streamCalibrationMessage: null,
    streamText: full,
  });
}

/** SSE `calibration`: running shows banner; `complete` clears it so UI shows "Starting model…" until tokens. */
function patchStreamCalibrationFromSse(
  chatId: string,
  p: { phase?: string; message?: string }
) {
  if (p.phase === "complete") {
    patchActiveChatStream(chatId, { streamCalibrationMessage: null });
    return;
  }
  patchActiveChatStream(chatId, {
    streamCalibrationMessage:
      typeof p.message === "string" && p.message.trim() ? p.message.trim() : "Calibrating model...",
  });
}

function ChevronSm({ className }: { className?: string }) {
  return (
    <svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M6 9l6 6 6-6" strokeLinecap="round" />
    </svg>
  );
}

function ChevronBackIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

function ScrollToBottomFab({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Scroll to bottom"
      onClick={onClick}
      className="pointer-events-auto absolute bottom-36 left-1/2 z-[40] flex h-10 w-10 -translate-x-1/2 items-center justify-center rounded-full border border-[var(--sidebar-border)] bg-[var(--panel)]/95 text-[var(--foreground)] shadow-lg backdrop-blur-sm hover:bg-[var(--surface-hover)]"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M12 5v14M19 12l-7 7-7-7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

type ChatPayload = {
  title: string;
  model: string;
  project?: { id: string; name: string } | null;
  projectId?: string | null;
};

export function ChatRoom({
  chatId,
  projectBackHref,
  projectBackLabel,
}: {
  chatId: string;
  projectBackHref?: string;
  projectBackLabel?: string;
}) {
  const latestChatIdRef = useRef(chatId);
  latestChatIdRef.current = chatId;
  const router = useRouter();
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);
  const [, setTitle] = useState("");
  const [model, setModel] = useState("");
  const modelRef = useRef(model);
  /** Keep in sync during render so async catalog refresh sees the latest model (not one frame behind useEffect). */
  modelRef.current = model;
  const [models, setModels] = useState<ModelRow[]>([]);
  const [loadedNames, setLoadedNames] = useState<string[]>([]);
  const [userDefaultModel, setUserDefaultModel] = useState<string | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  /** Live-stream post-search thinking keyed by assistant message id (survives endActiveChatStream). */
  const postSearchThinkingBridgeRef = useRef<Map<string, PostSearchThinkingBridge>>(new Map());
  const [postSearchBridgeById, setPostSearchBridgeById] = useState<
    Record<string, PostSearchThinkingBridge>
  >({});
  const [input, setInput] = useState("");
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [memoryComposer, setMemoryComposer] = useState<
    | { phase: "idle" }
    | { phase: "extracting" }
    | { phase: "proposal"; content: string }
    | { phase: "saved" }
  >({ phase: "idle" });
  const memoryExtractionGenRef = useRef(0);
  const memorySavedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (memorySavedTimerRef.current) clearTimeout(memorySavedTimerRef.current);
    };
  }, []);

  const activeStreamSnap = useActiveChatStreamSnapshot(chatId);
  const streaming = activeStreamSnap !== null;
  const bootingModel = activeStreamSnap?.bootingModel ?? false;
  const streamThinking = activeStreamSnap?.streamThinking ?? "";
  const streamText = activeStreamSnap?.streamText ?? "";
  const streamSearch = activeStreamSnap?.streamSearch ?? null;
  const streamSearchIntro = activeStreamSnap?.streamSearchIntro ?? null;
  const streamThinkingBeforeSearch = activeStreamSnap?.streamThinkingBeforeSearch ?? null;
  const streamPostSearchThinking = activeStreamSnap?.streamPostSearchThinking ?? null;
  const streamDeepResearch = activeStreamSnap?.streamDeepResearch ?? null;
  const streamCalibrationMessage = activeStreamSnap?.streamCalibrationMessage ?? null;
  const streamOllamaRestarting = activeStreamSnap?.streamOllamaRestarting ?? null;
  const [ejectingModelName, setEjectingModelName] = useState<string | null>(null);
  const [ejectConfirmName, setEjectConfirmName] = useState<string | null>(null);
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const [repetitionNotice, setRepetitionNotice] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [regenerateMenuId, setRegenerateMenuId] = useState<string | null>(null);
  const [infoMessageId, setInfoMessageId] = useState<string | null>(null);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  /** Controlled streaming "Thinking…" panel — false when each send/regenerate starts. */
  const [streamThinkingDetailsOpen, setStreamThinkingDetailsOpen] = useState(false);
  const [streamPostThinkingDetailsOpen, setStreamPostThinkingDetailsOpen] = useState(false);
  const [streamSearchDetailsOpen, setStreamSearchDetailsOpen] = useState(false);
  const [chatProject, setChatProject] = useState<{ id: string; name: string } | null>(null);
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);

  useEffect(() => {
    setChatProject(null);
  }, [chatId]);

  const resolvedProjectBackHref =
    projectBackHref ?? (chatProject ? `/projects/${chatProject.id}` : undefined);
  const resolvedProjectBackLabel =
    projectBackHref != null
      ? (projectBackLabel ?? "Project")
      : chatProject
        ? chatProject.name
        : "Project";
  const [armWebSearchMode, setArmWebSearchMode] = useState<
    import("@/lib/web-search-mode").ArmWebSearchMode
  >(null);
  const [armDeepResearch, setArmDeepResearch] = useState(false);
  /** Server reports an in-flight generation (reload / other tab); triggers GET `/stream` subscribe. */
  const [serverStreamActive, setServerStreamActive] = useState(false);
  /** Execute stream: merge live research into this assistant row (stored on the stream snapshot so it survives navigation). */
  const drLiveMessageId = activeStreamSnap?.streamDeepResearchBoundMessageId ?? null;
  const normalLiveMessageId = activeStreamSnap?.streamNormalBoundMessageId ?? null;
  /** When the server row is already in `messages` (e.g. after reload); otherwise keep the bottom stream panel. */
  const normalBoundRowInView =
    Boolean(normalLiveMessageId) && messages.some((x) => x.id === normalLiveMessageId);
  /** Model load for research execute — show status on the plan row, not a separate assistant bubble. */
  const deepResearchExecuteBooting =
    Boolean(drLiveMessageId) &&
    !streamDeepResearch &&
    !streamSearch &&
    !streamThinking.trim() &&
    !(streamText.length > 0 && !drLiveMessageId && !normalLiveMessageId);
  const drSuppressThinkingRef = useRef(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pickerProbeRef = useRef<HTMLDivElement>(null);
  const plusMenuRef = useRef<HTMLDivElement>(null);
  /**
   * After stream end + refetch, restore scroll using distance from content bottom (px).
   * Avoids browser clamp + stick-to-bottom from yanking the user when they had scrolled up.
   */
  const pendingScrollPreserveBottomRef = useRef<number | null>(null);
  /** When true, new tokens / messages snap the scroll container to the bottom. Updated from user scroll. */
  const stickToBottomRef = useRef(true);
  /** Baseline for detecting a new appended row; reset when `chatId` changes. */
  const lastStickScrollChatIdRef = useRef(chatId);
  const prevMessagesLenForStickScrollRef = useRef(0);
  const streamThinkingPreRef = useRef<HTMLPreElement>(null);
  /** Wall time when streamed thinking first became non-empty (this reply). */
  const streamThinkingWallClockStartRef = useRef<number | null>(null);
  /** Frozen duration (ms) for pre-search thinking when intro/search begins. */
  const streamPreSearchThinkingFrozenMsRef = useRef<number | null>(null);
  /** Frozen duration (ms) for post-search thinking when the final answer begins. */
  const streamPostSearchThinkingFrozenMsRef = useRef<number | null>(null);
  /** Wall time when post-search continuation thinking begins (search complete). */
  const streamPostSearchThinkingWallClockStartRef = useRef<number | null>(null);
  const streamThinkingFreezeRefs = {
    wallClockStart: streamThinkingWallClockStartRef,
    preSearchFrozen: streamPreSearchThinkingFrozenMsRef,
    postSearchFrozen: streamPostSearchThinkingFrozenMsRef,
    postSearchWallClockStart: streamPostSearchThinkingWallClockStartRef,
  };
  const searchSseHooks = {
    onSearchRunning: () => freezePreSearchThinkingMs(streamThinkingFreezeRefs),
    onSearchComplete: () => {
      streamPostSearchThinkingWallClockStartRef.current = Date.now();
    },
  };
  const scrollBottomTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { resetLayout, layoutResetKey } = useComposerLayoutResetter();
  const streamingRef = useRef(false);
  const pendingFirstSendConsumedRef = useRef(false);
  /**
   * Synchronous ref-based cache of the last unbound stream text + the bound
   * message id (if known). Updated every render while streaming so that when
   * `endActiveChatStream` fires and `streaming` flips to false (synchronously,
   * via useSyncExternalStore), the frozen text is already present and the
   * bubble stays visible during the async refetch that follows.
   */
  const frozenStreamRef = useRef<{
    text: string;
    messageId: string | null;
  } | null>(null);
  /**
   * Absolute scrollTop captured the moment a stream ends so we can restore
   * the exact viewport position after the post-stream refetch updates the DOM.
   * While this is non-null, `queueScrollMainToBottom` is suppressed so the
   * refetch layout shift doesn't yank the user's scroll position.
   */
  const preserveScrollTopRef = useRef<number | null>(null);
  const stopStreaming = useCallback(() => {
    void fetch(`/api/chats/${chatId}/stream`, { method: "DELETE" }).catch(() => {});
    abortActiveChatStream(chatId);
    const snap = getActiveChatStreamSnapshot(chatId);
    const msgId = snap?.streamNormalBoundMessageId;
    if (msgId && snap) {
      const post = resolvePostSearchThinkingFromSnapshot(snap);
      const before = snap.streamThinkingBeforeSearch?.trim();
      const durationMs = streamPostSearchThinkingFrozenMsRef.current;
      const cur = postSearchThinkingBridgeRef.current.get(msgId) ?? {};
      if (post || before || durationMs != null || cur.post) {
        const mergedPost = growThinkingSegment(cur.post ?? "", post);
        const merged: PostSearchThinkingBridge = {
          post: mergedPost || cur.post,
          before: before || cur.before,
          durationMs: durationMs ?? cur.durationMs ?? null,
        };
        postSearchThinkingBridgeRef.current.set(msgId, merged);
        setPostSearchBridgeById((prev) => ({ ...prev, [msgId]: merged }));
        setMessages((prev) =>
          mergePostSearchBridgeIntoMessages(prev, postSearchThinkingBridgeRef.current)
        );
      }
    }
    // Hard reset client stream state so the UI recovers even if SSE `finally` never runs
    // (broken connection / stuck reader). Without this, Stop only aborted and could leave
    // `streaming` true until reload.
    endActiveChatStream(chatId);
    streamingRef.current = false;
    resetStreamThinkingFreezeRefs({
      wallClockStart: streamThinkingWallClockStartRef,
      preSearchFrozen: streamPreSearchThinkingFrozenMsRef,
      postSearchFrozen: streamPostSearchThinkingFrozenMsRef,
      postSearchWallClockStart: streamPostSearchThinkingWallClockStartRef,
    });
    drSuppressThinkingRef.current = false;
    setServerStreamActive(false);
    dispatchChatEnsureFresh(chatId);
    window.dispatchEvent(new Event("chats:refresh"));
  }, [chatId]);

  useEffect(() => {
    streamingRef.current = streaming;
  }, [streaming]);

  /** Latch post-search reasoning into bridge while it streams (before live snap is cleared). */
  useEffect(() => {
    const msgId = normalLiveMessageId;
    if (!msgId || !activeStreamSnap) return;
    const search = activeStreamSnap.streamSearch;
    if (!search || search.status === "running") return;
    const resolved = resolvePostSearchThinkingFromSnapshot(activeStreamSnap);
    if (!resolved.trim()) return;
    const prev = postSearchThinkingBridgeRef.current.get(msgId);
    const nextPost = growThinkingSegment(prev?.post ?? "", resolved);
    if (nextPost === (prev?.post ?? "").trim()) return;
    const merged: PostSearchThinkingBridge = {
      post: nextPost,
      before: activeStreamSnap.streamThinkingBeforeSearch?.trim() || prev?.before,
      durationMs:
        streamPostSearchThinkingFrozenMsRef.current ?? prev?.durationMs ?? null,
    };
    postSearchThinkingBridgeRef.current.set(msgId, merged);
    setPostSearchBridgeById((p) => ({ ...p, [msgId]: merged }));
  }, [
    activeStreamSnap,
    normalLiveMessageId,
    activeStreamSnap?.streamThinking,
    activeStreamSnap?.streamPostSearchThinking,
    activeStreamSnap?.streamText,
    activeStreamSnap?.streamSearch,
    activeStreamSnap?.streamSearchIntro,
  ]);

  // Synchronously keep frozenStreamRef current during every render while the
  // unbound bubble is active. This runs inline (not in an effect) so the ref
  // is updated before any children render in the same pass.
  if (streaming && streamText && !drLiveMessageId && !normalBoundRowInView) {
    frozenStreamRef.current = { text: streamText, messageId: normalLiveMessageId };
  }

  // Clear the frozen ref once the expected assistant message lands in the list
  // with real content (i.e. the post-stream refetch has completed).
  if (frozenStreamRef.current) {
    const mid = frozenStreamRef.current.messageId;
    const landed = mid
      ? messages.some((m) => m.id === mid && m.content.trim())
      : messages.some((m) => m.role === "assistant" && m.content.trim() && !m.id.startsWith("temp-"));
    if (landed) frozenStreamRef.current = null;
  }

  // True while we should show a frozen ghost bubble: stream just ended but
  // the assistant message hasn't arrived in the message list yet.
  const showFrozenBubble =
    !streaming &&
    !normalBoundRowInView &&
    !!frozenStreamRef.current?.text;

  const updateStickFromScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = dist <= CHAT_STICK_BOTTOM_PX;
    setShowJumpToBottom(dist > CHAT_JUMP_SHOW_PX);
  }, []);

  const jumpToBottomSmooth = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    stickToBottomRef.current = true;
    setShowJumpToBottom(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, []);

  /**
   * While streaming, throttle smooth scrolls so stick-to-bottom feels softer and is easier to escape.
   * After streaming ends, scroll immediately (still smooth) so the final message settles without lag.
   */
  const queueScrollMainToBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el || !stickToBottomRef.current) return;
    // Don't fight the post-stream scroll-restore that's about to fire.
    if (preserveScrollTopRef.current !== null) return;
    const run = () => {
      scrollBottomTimerRef.current = null;
      const c = scrollContainerRef.current;
      // Re-check here: the timer closure captures nothing from render so we
      // must guard against firing after stream-end scroll-preserve kicks in.
      if (c && stickToBottomRef.current && preserveScrollTopRef.current === null) {
        c.scrollTo({ top: c.scrollHeight, behavior: "smooth" });
      }
    };
    if (!streamingRef.current) {
      if (scrollBottomTimerRef.current) {
        clearTimeout(scrollBottomTimerRef.current);
        scrollBottomTimerRef.current = null;
      }
      run();
      return;
    }
    if (scrollBottomTimerRef.current) return;
    scrollBottomTimerRef.current = setTimeout(run, CHAT_SCROLL_SMOOTH_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (scrollBottomTimerRef.current) clearTimeout(scrollBottomTimerRef.current);
    };
  }, []);

  /**
   * When a new message row is appended during an active stream, pin scroll immediately.
   * Otherwise `queueScrollMainToBottom` may defer smooth scroll while `updateStickFromScroll` runs in the
   * same frame and clears stick (transient distance-from-bottom before scrollTop updates).
   */
  useLayoutEffect(() => {
    const chatChanged = lastStickScrollChatIdRef.current !== chatId;
    if (chatChanged) {
      lastStickScrollChatIdRef.current = chatId;
      prevMessagesLenForStickScrollRef.current = messages.length;
      return;
    }
    const n = messages.length;
    const prev = prevMessagesLenForStickScrollRef.current;
    prevMessagesLenForStickScrollRef.current = n;
    if (n <= prev) return;
    if (!streamingRef.current) return;
    if (!stickToBottomRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, chatId]);

  /** After DOM updates from messages or stream tokens: follow the bottom only if the user was already there. */
  useLayoutEffect(() => {
    queueScrollMainToBottom();
  }, [
    messages,
    streamSearch,
    streamDeepResearch,
    bootingModel,
    streaming,
    queueScrollMainToBottom,
  ]);

  useLayoutEffect(() => {
    if (!streaming) return;
    void streamTextRef.current;
    void streamThinkingRef.current;
    queueScrollMainToBottom();
  });

  /** When the thinking panel is open, keep its <pre> pinned to the latest line. */
  useLayoutEffect(() => {
    if (!streamThinkingDetailsOpen) return;
    const pre = streamThinkingPreRef.current;
    if (pre) pre.scrollTop = pre.scrollHeight;
    queueScrollMainToBottom();
  }, [streamThinking, streamThinkingDetailsOpen, queueScrollMainToBottom]);

  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch("/api/settings");
        if (!r.ok) return;
        const d = (await r.json()) as { webSearchEnabled?: boolean };
        setWebSearchEnabled(d.webSearchEnabled === true);
      } catch {
        /* ignore */
      }
    })();
  }, [chatId]);

  useEffect(() => {
    if (!plusMenuOpen) return;
    function onDoc(e: MouseEvent) {
      if (plusMenuRef.current?.contains(e.target as Node)) return;
      setPlusMenuOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [plusMenuOpen]);

  useLayoutEffect(() => {
    updateStickFromScroll();
  }, [messages.length, streaming, updateStickFromScroll]);

  /** Apply scroll position saved when a stream ended while the user was not following the bottom. */
  useLayoutEffect(() => {
    const d = pendingScrollPreserveBottomRef.current;
    if (d === null) return;
    pendingScrollPreserveBottomRef.current = null;
    const el = scrollContainerRef.current;
    if (!el) return;
    const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
    el.scrollTop = Math.max(0, Math.min(maxTop, el.scrollHeight - el.clientHeight - d));
    updateStickFromScroll();
  }, [messages, updateStickFromScroll]);

  /**
   * When a stream ends and the post-stream refetch updates the message list,
   * restore the exact scrollTop that was captured at stream-end so the user's
   * view doesn't jump. Clears the ref so normal scroll behaviour resumes.
   */
  useLayoutEffect(() => {
    const saved = preserveScrollTopRef.current;
    if (saved === null) return;
    preserveScrollTopRef.current = null;
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTop = Math.min(saved, Math.max(0, el.scrollHeight - el.clientHeight));
    updateStickFromScroll();
  }, [messages, updateStickFromScroll]);

  const capturePostSearchThinkingBridge = useCallback((overrideMessageId?: string) => {
    const snap = getActiveChatStreamSnapshot(chatId);
    const msgId = overrideMessageId ?? snap?.streamNormalBoundMessageId;
    if (!msgId || !snap) return;
    const post = resolvePostSearchThinkingFromSnapshot(snap);
    const before = snap.streamThinkingBeforeSearch?.trim();
    const durationMs = streamPostSearchThinkingFrozenMsRef.current;
    const cur = postSearchThinkingBridgeRef.current.get(msgId) ?? {};
    if (!post && !before && durationMs == null && !cur.post) return;
    const mergedPost = growThinkingSegment(cur.post ?? "", post);
    const merged: PostSearchThinkingBridge = {
      post: mergedPost || cur.post,
      before: before || cur.before,
      durationMs: durationMs ?? cur.durationMs ?? null,
    };
    postSearchThinkingBridgeRef.current.set(msgId, merged);
    setPostSearchBridgeById((prev) => ({ ...prev, [msgId]: merged }));
  }, [chatId]);

  const refetchMessagesOnly = useCallback(async () => {
    const msgRes = await fetch(`/api/chats/${chatId}/messages`);
    if (!msgRes.ok) return false;
    const md = (await msgRes.json()) as {
      messages?: Msg[];
      chat?: { title: string; model: string };
      streamActive?: boolean;
    };
    setMessages(
      mergePostSearchBridgeIntoMessages(
        md.messages ?? [],
        postSearchThinkingBridgeRef.current
      )
    );
    if (md.chat) {
      setTitle(md.chat.title);
      setModel(md.chat.model ?? "");
    }
    if (typeof md.streamActive === "boolean") {
      setServerStreamActive(md.streamActive);
    }
    return true;
  }, [chatId]);

  /** If the server is still generating, reconnect via GET /stream instead of dropping the stream. */
  const finishSseSession = useCallback(async () => {
    try {
      const msgRes = await fetch(`/api/chats/${chatId}/messages`);
      if (msgRes.ok) {
        const md = (await msgRes.json()) as { streamActive?: boolean };
        if (md.streamActive) {
          setServerStreamActive(true);
          return;
        }
      }
    } catch {
      /* ignore */
    }
    setServerStreamActive(false);
    capturePostSearchThinkingBridge();
    setMessages((prev) =>
      mergePostSearchBridgeIntoMessages(prev, postSearchThinkingBridgeRef.current)
    );
    endActiveChatStream(chatId);
    dispatchChatEnsureFresh(chatId);
  }, [capturePostSearchThinkingBridge, chatId]);

  const applyStreamSseStart = useCallback((detail?: ChatSseStartDetail) => {
    if (detail?.planAssistantMessageId) {
      drSuppressThinkingRef.current = true;
      patchActiveChatStream(chatId, {
        bootingModel: true,
        streamDeepResearchBoundMessageId: detail.planAssistantMessageId,
        streamNormalBoundMessageId: null,
      });
      return;
    }
    drSuppressThinkingRef.current = false;
    const nid = detail?.assistantMessageId?.trim();
    patchActiveChatStream(chatId, {
      bootingModel: true,
      ...(nid
        ? { streamNormalBoundMessageId: nid, streamDeepResearchBoundMessageId: null }
        : {}),
    });
  }, [chatId]);

  const handleStreamNotice = useCallback((n: ChatSseNoticePayload) => {
    if (n.code === "repetition_loop") {
      setRepetitionNotice({
        title: "Response stopped: repetition loop",
        message: n.message,
      });
    }
  }, []);

  const handleOllamaRestartingSse = useCallback(
    (p: { phase: string; message?: string }) => {
      if (p.phase === "complete") {
        // Ollama restart just finished; the real stream is about to load again. We had set
        // `bootingModel: false` while the restart line was shown — without restoring loading,
        // the assistant bubble can look empty (no "Starting model…" and no tokens yet).
        patchActiveChatStream(chatId, { streamOllamaRestarting: null, bootingModel: true });
        return;
      }
      patchActiveChatStream(chatId, {
        streamOllamaRestarting: p.message?.trim() || "Ollama error, restarting...",
        bootingModel: false,
        streamCalibrationMessage: null,
      });
    },
    [chatId]
  );

  const settingsCtx = useUserSettingsContext();

  const showMemorySavedPill = useCallback(() => {
    setMemoryComposer({ phase: "saved" });
    if (memorySavedTimerRef.current) clearTimeout(memorySavedTimerRef.current);
    memorySavedTimerRef.current = setTimeout(() => {
      setMemoryComposer({ phase: "idle" });
      memorySavedTimerRef.current = null;
    }, 2500);
  }, []);

  const dismissMemoryComposer = useCallback(() => {
    memoryExtractionGenRef.current += 1;
    setMemoryComposer({ phase: "idle" });
  }, []);

  const handleMemoryApprove = useCallback(
    async (content: string) => {
      memoryExtractionGenRef.current += 1;
      try {
        await fetch("/api/memories", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content }),
        });
      } catch {
        /* ignore */
      }
      showMemorySavedPill();
    },
    [showMemorySavedPill]
  );

  const handleStreamDone = useCallback(
    (payload: { stats?: Record<string, unknown>; assistantMessageId?: string }) => {
      const assistantId =
        typeof payload.assistantMessageId === "string"
          ? payload.assistantMessageId.trim()
          : "";
      capturePostSearchThinkingBridge(assistantId || undefined);
      setMessages((prev) =>
        mergePostSearchBridgeIntoMessages(prev, postSearchThinkingBridgeRef.current)
      );
      const stats = payload.stats;
      if (stats?.stopReason === "repetition_loop" && stats?.stoppedByRepetition === true) {
        setRepetitionNotice((prev) =>
          prev ?? {
            title: "Response stopped: repetition loop",
            message: REPETITION_LOOP_FALLBACK_MESSAGE,
          }
        );
      }
      notifyReplyFinished(settingsCtx?.settings ?? null);

      if (stats?.streamFailed === true || !assistantId) return;

      const modelName =
        typeof stats?.model === "string" && stats.model.trim() ? stats.model.trim() : modelRef.current.trim();

      memoryExtractionGenRef.current += 1;
      const extractionGen = memoryExtractionGenRef.current;
      setMemoryComposer({ phase: "extracting" });

      void requestMemoryExtractionAfterReply({
        chatId,
        assistantMessageId: assistantId,
        model: modelName || undefined,
        settings: settingsCtx?.settings ?? null,
        onProposal: (content) => {
          if (extractionGen !== memoryExtractionGenRef.current) return;
          setMemoryComposer({ phase: "proposal", content });
        },
        onSaved: () => {
          if (extractionGen !== memoryExtractionGenRef.current) return;
          showMemorySavedPill();
        },
        onComplete: () => {
          if (extractionGen !== memoryExtractionGenRef.current) return;
          setMemoryComposer({ phase: "idle" });
        },
      });
    },
    [capturePostSearchThinkingBridge, chatId, showMemorySavedPill, settingsCtx?.settings]
  );

  const runStreamSend = useCallback(
    async (
      modelForReq: string,
      text: string,
      attachments?: AttachmentPayload[],
      webSearch?: boolean,
      deepResearch?: boolean,
      webSearchMode?: import("@/lib/web-search-mode").WebSearchMode
    ) => {
      if (!text.trim() && !attachments?.length) return;
      if (!modelForReq.trim()) return;
      if (isChatStreamActive(chatId)) return;

      const ac = new AbortController();
      beginActiveChatStream(chatId, ac, modelForReq);

      stickToBottomRef.current = true;
      setStreamThinkingDetailsOpen(false);
      setStreamPostThinkingDetailsOpen(false);
      setStreamSearchDetailsOpen(false);
      postSearchThinkingBridgeRef.current.clear();
      setPostSearchBridgeById({});
      resetStreamThinkingFreezeRefs(streamThinkingFreezeRefs);
      streamingRef.current = true;
      drSuppressThinkingRef.current = false;

      const optimistic: Msg = {
        id: `temp-${Date.now()}`,
        role: "user",
        content: text.trim(),
        attachmentsMeta: attachments?.length
          ? JSON.stringify(
              attachments.map((a) => {
                const mimeType = effectiveMimeFromParts(a.name, a.mimeType);
                return {
                  name: a.name,
                  mimeType,
                  ...(mimeType.startsWith("image/")
                    ? { data: normalizeAttachmentBase64(a.data) }
                    : {}),
                };
              })
            )
          : null,
        createdAt: new Date().toISOString(),
      };
      setMessages((m) => [...m, optimistic]);

      const sseHandlers: ChatSseHandlers = {
            onStart: (detail) => {
              applyStreamSseStart(detail);
            },
            onSearch: (p) => {
              patchSearchFromSse(chatId, p, setStreamSearchDetailsOpen, searchSseHooks);
            },
            onDeepResearch: (p) => {
              const snap = getActiveChatStreamSnapshot(chatId);
              const next = mergeDeepResearchSseIntoState(snap?.streamDeepResearch ?? null, p);
              patchActiveChatStream(chatId, {
                bootingModel: false,
                streamCalibrationMessage: null,
                streamDeepResearch: next,
              });
            },
            onCalibration: (p) => {
              patchStreamCalibrationFromSse(chatId, p);
            },
            onThinking: (full, meta) => {
              if (drSuppressThinkingRef.current) return;
              if (full.trim() && streamThinkingWallClockStartRef.current === null) {
                streamThinkingWallClockStartRef.current = Date.now();
              }
              patchStreamThinking(chatId, full, meta);
            },
            onDelta: (full) => {
              applyStreamTextDelta(chatId, full, streamThinkingFreezeRefs);
            },
            onTitle: (t) => setTitle(t),
            onError: (m) => setAlertMessage(m),
            onNotice: handleStreamNotice,
            onOllamaRestarting: handleOllamaRestartingSse,
            onDone: handleStreamDone,
      };

      try {
        const res = await fetch(`/api/chats/${chatId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content: text,
            attachments,
            ...(webSearch ? { webSearch: true } : {}),
            ...(webSearch && webSearchMode ? { webSearchMode } : {}),
            ...(deepResearch ? { deepResearch: true } : {}),
          }),
          signal: ac.signal,
        });

        if (res.status === 409) {
          setMessages((m) => m.filter((x) => x.id !== optimistic.id));
          const err409 = (await res.json().catch(() => ({}))) as ApiErrorBody;
          if (err409.code === "CONCURRENT_LIMIT") {
            setAlertMessage(
              err409.error?.trim() ||
                "Too many chats are generating at once. Wait for one to finish or ask an admin to raise the limit."
            );
            return;
          }
          const sub = await fetch(`/api/chats/${chatId}/stream`, {
            headers: { Accept: "text/event-stream" },
            signal: ac.signal,
            cache: "no-store",
          });
          const ct = sub.headers.get("content-type") ?? "";
          if (sub.ok && ct.includes("text/event-stream") && sub.body) {
            window.dispatchEvent(new Event("chats:refresh"));
            await consumeChatMessageSse(sub.body.getReader(), sseHandlers, { signal: ac.signal });
          } else {
            setAlertMessage(
              "A response is already generating in this chat. Open this chat again to follow it."
            );
          }
          return;
        }

        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as ApiErrorBody;
          setMessages((m) => m.filter((x) => x.id !== optimistic.id));
          setAlertMessage(formatApiError(err));
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) return;

        window.dispatchEvent(new Event("chats:refresh"));

        await consumeChatMessageSse(reader, sseHandlers, { signal: ac.signal });
      } catch (e) {
        if (!ac.signal.aborted) {
          setMessages((m) => m.filter((x) => x.id !== optimistic.id));
          setAlertMessage(e instanceof Error ? e.message : "Request failed");
        }
      } finally {
        // Cancel any pending smooth-scroll timer so it can't fire after we've
        // captured the scroll position — the timer closure doesn't recheck guards.
        if (scrollBottomTimerRef.current) {
          clearTimeout(scrollBottomTimerRef.current);
          scrollBottomTimerRef.current = null;
        }
        const scrollEl = scrollContainerRef.current;
        // Always capture absolute scrollTop so we can restore the exact view
        // after the refetch, regardless of whether stick-to-bottom was active.
        if (scrollEl) preserveScrollTopRef.current = scrollEl.scrollTop;
        pendingScrollPreserveBottomRef.current = null;
        await finishSseSession();
        streamingRef.current = false;
        resetStreamThinkingFreezeRefs(streamThinkingFreezeRefs);
        window.dispatchEvent(new Event("chats:refresh"));
      }
    },
    [applyStreamSseStart, chatId, finishSseSession, handleOllamaRestartingSse, handleStreamDone, handleStreamNotice]
  );

  const runDeepResearchExecute = useCallback(
    async (planAssistantMessageId: string, steps: DeepResearchPlanItem[]) => {
      const cleaned = steps
        .map((s) => ({ title: s.title.trim(), detail: s.detail.trim() }))
        .filter((s) => s.title.length > 0);
      if (!cleaned.length) return;
      if (isChatStreamActive(chatId)) return;

      const ac = new AbortController();
      beginActiveChatStream(chatId, ac, model.trim());
      patchActiveChatStream(chatId, {
        streamDeepResearchBoundMessageId: planAssistantMessageId,
        streamNormalBoundMessageId: null,
      });
      drSuppressThinkingRef.current = true;

      stickToBottomRef.current = true;
      setStreamThinkingDetailsOpen(false);
      setStreamPostThinkingDetailsOpen(false);
      setStreamSearchDetailsOpen(false);
      postSearchThinkingBridgeRef.current.clear();
      setPostSearchBridgeById({});
      resetStreamThinkingFreezeRefs(streamThinkingFreezeRefs);
      streamingRef.current = true;

      try {
        const res = await fetch(`/api/chats/${chatId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content: "",
            deepResearchExecute: true,
            planAssistantMessageId,
            planSteps: cleaned,
          }),
          signal: ac.signal,
        });

        const drSseHandlers: ChatSseHandlers = {
          onStart: (detail) => {
            drSuppressThinkingRef.current = true;
            patchActiveChatStream(chatId, {
              bootingModel: true,
              streamDeepResearchBoundMessageId:
                detail?.planAssistantMessageId ?? planAssistantMessageId,
              streamNormalBoundMessageId: null,
            });
          },
          onCalibration: (p) => {
            patchStreamCalibrationFromSse(chatId, p);
          },
          onDeepResearch: (p) => {
            const snap = getActiveChatStreamSnapshot(chatId);
            const next = mergeDeepResearchSseIntoState(snap?.streamDeepResearch ?? null, p);
            patchActiveChatStream(chatId, {
              bootingModel: false,
              streamCalibrationMessage: null,
              streamDeepResearch: next,
            });
          },
          onThinking: (full, meta) => {
            if (drSuppressThinkingRef.current) return;
            if (full.trim() && streamThinkingWallClockStartRef.current === null) {
              streamThinkingWallClockStartRef.current = Date.now();
            }
            patchStreamThinking(chatId, full, meta);
          },
          onDelta: (full) => {
            applyStreamTextDelta(chatId, full, streamThinkingFreezeRefs);
          },
          onTitle: (t) => setTitle(t),
          onError: (m) => setAlertMessage(m),
          onNotice: handleStreamNotice,
          onOllamaRestarting: handleOllamaRestartingSse,
          onDone: handleStreamDone,
        };

        if (res.status === 409) {
          const err409 = (await res.json().catch(() => ({}))) as ApiErrorBody;
          if (err409.code === "CONCURRENT_LIMIT") {
            setAlertMessage(
              err409.error?.trim() ||
                "Too many chats are generating at once. Wait for one to finish or ask an admin to raise the limit."
            );
            return;
          }
          const sub = await fetch(`/api/chats/${chatId}/stream`, {
            headers: { Accept: "text/event-stream" },
            signal: ac.signal,
            cache: "no-store",
          });
          const ct = sub.headers.get("content-type") ?? "";
          if (sub.ok && ct.includes("text/event-stream") && sub.body) {
            window.dispatchEvent(new Event("chats:refresh"));
            await consumeChatMessageSse(sub.body.getReader(), drSseHandlers, { signal: ac.signal });
          } else {
            setAlertMessage(
              "Research is already running in this chat. Open this chat again to follow it."
            );
          }
          return;
        }

        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as ApiErrorBody;
          setAlertMessage(formatApiError(err));
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) return;

        window.dispatchEvent(new Event("chats:refresh"));

        await consumeChatMessageSse(reader, drSseHandlers, { signal: ac.signal });
      } catch (e) {
        if (!ac.signal.aborted) {
          setAlertMessage(e instanceof Error ? e.message : "Request failed");
        }
      } finally {
        if (scrollBottomTimerRef.current) {
          clearTimeout(scrollBottomTimerRef.current);
          scrollBottomTimerRef.current = null;
        }
        const scrollEl = scrollContainerRef.current;
        if (scrollEl) preserveScrollTopRef.current = scrollEl.scrollTop;
        pendingScrollPreserveBottomRef.current = null;
        drSuppressThinkingRef.current = false;
        await finishSseSession();
        streamingRef.current = false;
        resetStreamThinkingFreezeRefs(streamThinkingFreezeRefs);
        window.dispatchEvent(new Event("chats:refresh"));
      }
    },
    [chatId, finishSseSession, handleOllamaRestartingSse, handleStreamDone, handleStreamNotice, model]
  );

  const runRegenerate = useCallback(
    async (assistantId: string, options: RegenerateOptions) => {
      if (isChatStreamActive(chatId)) return;
      setRegenerateMenuId(null);

      const ac = new AbortController();
      beginActiveChatStream(chatId, ac, model.trim());
      drSuppressThinkingRef.current = false;

      stickToBottomRef.current = true;
      setStreamThinkingDetailsOpen(false);
      setStreamPostThinkingDetailsOpen(false);
      resetStreamThinkingFreezeRefs(streamThinkingFreezeRefs);
      streamingRef.current = true;
      setMessages((prev) => {
        const idx = prev.findIndex((x) => x.id === assistantId);
        if (idx < 0) return prev;
        return prev.slice(0, idx);
      });

      const regenHandlers: ChatSseHandlers = {
        onStart: (detail) => {
          applyStreamSseStart(detail);
        },
        onCalibration: (p) => {
          patchStreamCalibrationFromSse(chatId, p);
        },
        onThinking: (full, meta) => {
          if (drSuppressThinkingRef.current) return;
          if (full.trim() && streamThinkingWallClockStartRef.current === null) {
            streamThinkingWallClockStartRef.current = Date.now();
          }
          patchStreamThinking(chatId, full, meta);
        },
        onDelta: (full) => {
          applyStreamTextDelta(chatId, full, streamThinkingFreezeRefs);
        },
        onTitle: (t) => setTitle(t),
        onError: (m) => setAlertMessage(m),
        onNotice: handleStreamNotice,
        onOllamaRestarting: handleOllamaRestartingSse,
        onDone: handleStreamDone,
      };

      try {
        const res = await fetch(`/api/chats/${chatId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content: "",
            regenerateAssistantId: assistantId,
            regenerateStyle: options.style,
            regenerateInstruction: options.instruction?.trim() || undefined,
            webSearch: options.webSearch === true ? true : undefined,
            ...(options.webSearch === true && options.webSearchMode
              ? { webSearchMode: options.webSearchMode }
              : {}),
          }),
          signal: ac.signal,
        });

        if (res.status === 409) {
          const err409 = (await res.json().catch(() => ({}))) as ApiErrorBody;
          if (err409.code === "CONCURRENT_LIMIT") {
            setAlertMessage(
              err409.error?.trim() ||
                "Too many chats are generating at once. Wait for one to finish or ask an admin to raise the limit."
            );
            await refetchMessagesOnly();
            return;
          }
          const sub = await fetch(`/api/chats/${chatId}/stream`, {
            headers: { Accept: "text/event-stream" },
            signal: ac.signal,
            cache: "no-store",
          });
          const ct = sub.headers.get("content-type") ?? "";
          if (sub.ok && ct.includes("text/event-stream") && sub.body) {
            window.dispatchEvent(new Event("chats:refresh"));
            await consumeChatMessageSse(sub.body.getReader(), regenHandlers, { signal: ac.signal });
          } else {
            setAlertMessage("A response is already generating. Refresh this chat to follow it.");
            await refetchMessagesOnly();
          }
          return;
        }

        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as ApiErrorBody;
          setAlertMessage(formatApiError(err, "Regenerate failed"));
          await refetchMessagesOnly();
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) {
          await refetchMessagesOnly();
          return;
        }

        window.dispatchEvent(new Event("chats:refresh"));

        await consumeChatMessageSse(reader, regenHandlers, { signal: ac.signal });
      } catch (e) {
        if (!ac.signal.aborted) {
          setAlertMessage(e instanceof Error ? e.message : "Regenerate failed");
          await refetchMessagesOnly();
        }
      } finally {
        if (scrollBottomTimerRef.current) {
          clearTimeout(scrollBottomTimerRef.current);
          scrollBottomTimerRef.current = null;
        }
        const scrollEl = scrollContainerRef.current;
        if (scrollEl) preserveScrollTopRef.current = scrollEl.scrollTop;
        pendingScrollPreserveBottomRef.current = null;
        drSuppressThinkingRef.current = false;
        await finishSseSession();
        streamingRef.current = false;
        resetStreamThinkingFreezeRefs(streamThinkingFreezeRefs);
        window.dispatchEvent(new Event("chats:refresh"));
      }
    },
    [
      applyStreamSseStart,
      chatId,
      finishSseSession,
      handleOllamaRestartingSse,
      handleStreamDone,
      handleStreamNotice,
      model,
      refetchMessagesOnly,
    ]
  );

  const handleRegenerateMenuToggle = useCallback((id: string) => {
    setRegenerateMenuId((cur) => (cur === id ? null : id));
  }, []);

  const handleRegenerateMenuClose = useCallback(() => {
    setRegenerateMenuId(null);
  }, []);

  const handleInfoToggle = useCallback((id: string) => {
    setInfoMessageId((cur) => (cur === id ? null : id));
  }, []);

  const handleRunRegenerate = useCallback(
    (id: string, options: RegenerateOptions) => {
      void runRegenerate(id, options);
    },
    [runRegenerate]
  );

  const handleDeepResearchStart = useCallback(
    (messageId: string, edited: DeepResearchPlanItem[]) => {
      void runDeepResearchExecute(messageId, edited);
    },
    [runDeepResearchExecute]
  );

  const refreshCatalog = useCallback(async () => {
    const modRes = await fetch("/api/ollama/models");
    const mj = await readResponseJson(modRes, {} as {
      models?: ModelRow[];
      loadedNames?: string[];
      userDefaultModel?: string | null;
      error?: string;
      detail?: string;
    });
    const catalog = mj.models ?? [];
    const userDefaultModel = mj.userDefaultModel ?? null;
    setLoadedNames(mj.loadedNames ?? []);
    setUserDefaultModel(userDefaultModel);
    if (modRes.ok) setModelsError(null);
    else setModelsError(mj.error ?? mj.detail ?? "Models unavailable");
    return { catalog, userDefaultModel };
  }, []);

  /** Ollama list + loaded-in-memory names; merges current chat model if not yet in catalog (same rules as `load`). */
  const refreshOllamaPickerData = useCallback(async () => {
    const { catalog } = await refreshCatalog();
    const chatModel = modelRef.current.trim();
    const merged =
      chatModel && !catalog.some((x) => x.name === chatModel)
        ? [{ name: chatModel }, ...catalog]
        : catalog;
    setModels(merged);
  }, [refreshCatalog]);

  const onPickerCatalogRefresh = useCallback(() => {
    void refreshOllamaPickerData();
  }, [refreshOllamaPickerData]);

  const load = useCallback(async () => {
    const cid = chatId;
    const msgRes = await fetch(`/api/chats/${cid}/messages`);
    if (msgRes.status === 404) {
      routerRef.current.replace(projectBackHref ?? "/chat");
      return;
    }

    let chatModel = "";

    if (msgRes.ok) {
      const md = (await msgRes.json()) as {
        messages?: Msg[];
        chat?: ChatPayload;
        streamActive?: boolean;
        liveJob?: LiveJobSnapshot | null;
      };
      /** Skip replacing messages while this chat has an active SSE stream (local or background). */
      if (!isChatStreamActive(cid)) {
        setMessages(
          mergePostSearchBridgeIntoMessages(
            md.messages ?? [],
            postSearchThinkingBridgeRef.current
          )
        );
      }
      if (md.chat) {
        if (!isChatStreamActive(cid)) {
          setTitle(md.chat.title);
        }
        chatModel = md.chat.model?.trim() ?? "";
        setModel(chatModel);
        setChatProject(md.chat.project ?? null);
      }
      if (typeof md.streamActive === "boolean") {
        setServerStreamActive(md.streamActive);
      }
      if (md.streamActive && !isChatStreamActive(cid)) {
        const ac = new AbortController();
        const modelForStream = chatModel || md.chat?.model?.trim() || "";
        if (md.liveJob) {
          beginStreamHydratedFromLiveJob(cid, ac, modelForStream, md.liveJob);
        } else {
          beginRemoteStreamPlaceholder(cid, ac, modelForStream);
        }
      }
    } else {
      /** Messages route failed (e.g. DB error). Still load catalog + chat row so model picker is not empty. */
      try {
        const cr = await fetch(`/api/chats/${cid}`);
        if (cr.ok) {
          const cd = (await cr.json()) as { chat?: ChatPayload };
          if (cd.chat) {
            if (!isChatStreamActive(cid)) {
              setTitle(cd.chat.title);
            }
            chatModel = cd.chat.model?.trim() ?? "";
            setModel(chatModel);
            setChatProject(cd.chat.project ?? null);
          }
        }
      } catch {
        /* ignore */
      }
    }

    /** Ollama catalog can be slow; do not delay model/messages hydration on it (pending-first-send needs model). */
    void (async () => {
      const { catalog, userDefaultModel: resolvedDef } = await refreshCatalog();
      if (latestChatIdRef.current !== cid) return;
      const merged =
        chatModel && !catalog.some((x) => x.name === chatModel)
          ? [{ name: chatModel }, ...catalog]
          : catalog;
      setModels(merged);
      if (!chatModel.trim() && merged.length > 0) {
        const pick = resolvePickedModelName(merged, "", resolvedDef);
        if (latestChatIdRef.current !== cid) return;
        setModel(pick);
        try {
          await fetch(`/api/chats/${cid}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ model: pick }),
          });
        } catch {
          /* ignore */
        }
        window.dispatchEvent(new Event("chats:refresh"));
      }
    })();
  }, [chatId, refreshCatalog, projectBackHref]);

  useEffect(() => {
    void load();
  }, [load]);

  /** After reload (or other tab): server has `streamActive` → subscribe to GET `/stream`. */
  useEffect(() => {
    if (!serverStreamActive) return;
    if (!model.trim()) return;
    if (getActiveChatStreamSseConnected(chatId)) return;

    let cancelled = false;
    const ac = new AbortController();

    const reconnectHandlers: ChatSseHandlers = {
      onStart: (detail) => {
        applyStreamSseStart(detail);
      },
      onSearch: (p) => {
        patchSearchFromSse(chatId, p, setStreamSearchDetailsOpen, searchSseHooks);
      },
      onCalibration: (p) => {
        patchStreamCalibrationFromSse(chatId, p);
      },
      onDeepResearch: (p) => {
        const snap = getActiveChatStreamSnapshot(chatId);
        const next = mergeDeepResearchSseIntoState(snap?.streamDeepResearch ?? null, p);
        patchActiveChatStream(chatId, {
          bootingModel: false,
          streamCalibrationMessage: null,
          streamDeepResearch: next,
        });
      },
      onThinking: (full, meta) => {
        if (drSuppressThinkingRef.current) return;
        if (full.trim() && streamThinkingWallClockStartRef.current === null) {
          streamThinkingWallClockStartRef.current = Date.now();
        }
        patchStreamThinking(chatId, full, meta);
      },
      onDelta: (full) => {
        applyStreamTextDelta(chatId, full, streamThinkingFreezeRefs);
      },
      onTitle: (t) => setTitle(t),
      onError: (m) => setAlertMessage(m),
      onNotice: handleStreamNotice,
      onOllamaRestarting: handleOllamaRestartingSse,
      onDone: handleStreamDone,
    };

    void (async () => {
      try {
        const res = await fetch(`/api/chats/${chatId}/stream`, {
          headers: { Accept: "text/event-stream" },
          signal: ac.signal,
          cache: "no-store",
        });
        const ct = res.headers.get("content-type") ?? "";
        if (cancelled) return;
        if (!res.ok || !ct.includes("text/event-stream") || !res.body) {
          setServerStreamActive(false);
          return;
        }

        if (isChatStreamActive(chatId)) {
          replaceActiveChatStreamAbort(chatId, ac);
        } else {
          reattachActiveChatStream(chatId, ac, model.trim(), null);
        }
        markActiveChatStreamSseConnected(chatId);
        stickToBottomRef.current = true;
        streamingRef.current = true;
        const preSnap = getActiveChatStreamSnapshot(chatId);
        if (!preSnap?.streamThinking.trim()) {
          resetStreamThinkingFreezeRefs(streamThinkingFreezeRefs);
        }
        setStreamThinkingDetailsOpen(false);
      setStreamPostThinkingDetailsOpen(false);
        setStreamSearchDetailsOpen(false);

        window.dispatchEvent(new Event("chats:refresh"));
        await consumeChatMessageSse(res.body.getReader(), reconnectHandlers, { signal: ac.signal });
      } catch {
        if (!cancelled) setServerStreamActive(false);
      } finally {
        // Always clear in-flight stream state (including when `cancelled` — e.g. effect
        // cleanup / deps change). Skipping `endActiveChatStream` here left `entries` stuck so
        // `streaming` stayed true: thought spinner + action buttons never recovered.
        if (!cancelled) {
          if (scrollBottomTimerRef.current) {
            clearTimeout(scrollBottomTimerRef.current);
            scrollBottomTimerRef.current = null;
          }
          const scrollEl = scrollContainerRef.current;
          if (scrollEl) preserveScrollTopRef.current = scrollEl.scrollTop;
          pendingScrollPreserveBottomRef.current = null;
        } else {
          pendingScrollPreserveBottomRef.current = null;
        }
        drSuppressThinkingRef.current = false;
        await finishSseSession();
        streamingRef.current = false;
        resetStreamThinkingFreezeRefs(streamThinkingFreezeRefs);
        window.dispatchEvent(new Event("chats:refresh"));
      }
    })();

    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [
    applyStreamSseStart,
    chatId,
    finishSseSession,
    handleOllamaRestartingSse,
    handleStreamDone,
    handleStreamNotice,
    model,
    serverStreamActive,
  ]);

  useEffect(() => {
    pendingFirstSendConsumedRef.current = false;
  }, [chatId]);

  /** New thread from landing: first message payload in sessionStorage; send once model is known. */
  useEffect(() => {
    if (pendingFirstSendConsumedRef.current) return;
    if (!model.trim()) return;
    const pending = takePendingFirstSend(chatId);
    if (!pending) return;
    pendingFirstSendConsumedRef.current = true;
    void runStreamSend(
      model.trim(),
      pending.content,
      pending.attachments,
      pending.webSearch === true,
      pending.deepResearch === true,
      pending.webSearchMode
    );
  }, [chatId, model, runStreamSend]);

  useEffect(() => {
    function onRefresh() {
      /** Full reload replaces message state and drops optimistic `temp-*` rows while a stream is open. */
      if (streamingRef.current || isChatStreamActive(chatId)) {
        void refreshCatalog();
        return;
      }
      void load();
    }
    window.addEventListener("chats:refresh", onRefresh);
    return () => window.removeEventListener("chats:refresh", onRefresh);
  }, [chatId, load, refreshCatalog]);

  /** Refetch message rows when re-entering a chat that still has a background stream (user message may exist in DB). */
  useLayoutEffect(() => {
    if (isChatStreamActive(chatId)) {
      void refetchMessagesOnly();
    }
  }, [chatId, refetchMessagesOnly]);

  useEffect(() => {
    function onEnsureFresh(e: Event) {
      const d = (e as CustomEvent<{ chatId: string }>).detail;
      if (d?.chatId !== chatId) return;
      void (async () => {
        const ok = await refetchMessagesOnly();
        if (!ok) pendingScrollPreserveBottomRef.current = null;
      })();
    }
    window.addEventListener(CHAT_ENSURE_FRESH_EVENT, onEnsureFresh);
    return () => window.removeEventListener(CHAT_ENSURE_FRESH_EVENT, onEnsureFresh);
  }, [chatId, refetchMessagesOnly]);

  /** Drop eject busy state only once catalog shows the model unloaded (avoids yellow→green→gone flash). */
  useEffect(() => {
    if (!ejectingModelName) return;
    if (!loadedNames.includes(ejectingModelName)) {
      setEjectingModelName(null);
    }
  }, [loadedNames, ejectingModelName]);

  async function onModelChange(next: string) {
    setModel(next);
    await fetch(`/api/chats/${chatId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: next }),
    });
    window.dispatchEvent(new Event("chats:refresh"));
  }

  async function performEject(m: string) {
    const name = m.trim();
    if (!name || ejectingModelName) return;
    setEjectingModelName(name);
    try {
      const r = await fetch("/api/ollama/unload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: name }),
      });
      const j = (await r.json().catch(() => ({}))) as ApiErrorBody;
      if (!r.ok) {
        setAlertMessage(formatApiError(j, "Unload failed"));
        setEjectingModelName(null);
        return;
      }
      await load();
    } catch {
      setEjectingModelName(null);
    }
  }

  function appendPendingFilesFromList(fileList: FileList | File[]) {
    const arr = Array.from(fileList as Iterable<File>);
    const next: PendingFile[] = [];
    for (let i = 0; i < arr.length; i++) {
      const file = arr[i];
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setAlertMessage(`${file.name || "File"} is too large (max 12 MB).`);
        continue;
      }
      next.push({
        id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 9)}`,
        file,
      });
    }
    if (next.length) setPendingFiles((p) => [...p, ...next]);
  }

  function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const list = e.target.files;
    if (!list?.length) return;
    appendPendingFilesFromList(list);
    e.target.value = "";
  }

  async function send() {
    const text = input.trim();
    if ((!text && pendingFiles.length === 0) || streaming) return;
    if (!model.trim()) {
      setAlertMessage("Select a model first.");
      return;
    }
    const useDeepResearch = webSearchEnabled && armDeepResearch;
    const useWebSearch = webSearchEnabled && armWebSearchMode != null && !useDeepResearch;
    const webSearchModeForSend = armWebSearchMode ?? undefined;
    setArmWebSearchMode(null);
    setArmDeepResearch(false);
    const attachments =
      pendingFiles.length > 0
        ? await Promise.all(pendingFiles.map((p) => fileToAttachment(p.file)))
        : undefined;
    setInput("");
    setPendingFiles([]);
    resetLayout();
    await runStreamSend(
      model.trim(),
      text,
      attachments,
      useWebSearch,
      useDeepResearch,
      webSearchModeForSend
    );
  }

  const canSend =
    (input.trim().length > 0 || pendingFiles.length > 0) && !streaming && !!model.trim();
  const displayModel = model.trim() || "Assistant";
  /** Model for the in-flight request (frozen when the stream started; picker may change during load). */
  const streamModelLabel = activeStreamSnap?.requestModel?.trim() || displayModel;

  const chatChromeLayoutKey = `${chatId}|${model}|${String(streaming)}|${messages.length}|${resolvedProjectBackHref ?? ""}|${String(ejectingModelName ?? "")}|${streamModelLabel}|${modelsError ?? ""}`;
  const threadOverlapLayoutKey = `${chatChromeLayoutKey}|${String(showFrozenBubble)}|${messages.at(-1)?.id ?? ""}`;
  const streamTextRef = useRef(streamText);
  const streamThinkingRef = useRef(streamThinking);
  streamTextRef.current = streamText;
  streamThinkingRef.current = streamThinking;
  const threadTouchesPickerProbe = useThreadOverlapProbe(
    scrollContainerRef,
    pickerProbeRef,
    Boolean(model.trim()),
    threadOverlapLayoutKey
  );

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-[var(--background)]">
      <FileDropZone
        enabled={Boolean(model.trim()) && !streaming}
        onFilesDropped={(dt) => appendPendingFilesFromList(dt)}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      >
      <ChatTopMeasureShell
        layoutKey={chatChromeLayoutKey}
        overlapContent={threadTouchesPickerProbe}
        left={
          <>
            <div className="flex min-w-0 items-center gap-2 sm:gap-4">
              <MobileNavMenuButton />
              {resolvedProjectBackHref ? (
                <Link
                  href={resolvedProjectBackHref}
                  className="flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1.5 text-sm text-[var(--muted)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                  title={`Back to ${resolvedProjectBackLabel}`}
                >
                  <ChevronBackIcon className="h-5 w-5 shrink-0" />
                  <span className="hidden max-w-[140px] truncate sm:inline">{resolvedProjectBackLabel}</span>
                </Link>
              ) : null}
              <div
                ref={pickerProbeRef}
                className="relative w-fit min-w-0 max-w-full shrink"
              >
                <ModelPicker
                  value={model}
                  onChange={(n) => void onModelChange(n)}
                  models={models}
                  loadedNames={loadedNames}
                  error={modelsError}
                  userDefaultModel={userDefaultModel}
                  onEjectRequest={(name) => setEjectConfirmName(name)}
                  ejectingModelName={ejectingModelName}
                  loadingModelName={streaming && bootingModel ? streamModelLabel : null}
                  onDefaultSaved={(name) => setUserDefaultModel(name || null)}
                  onCatalogRefresh={onPickerCatalogRefresh}
                />
              </div>
            </div>
          </>
        }
      >
        {({ scrollSurfaceStyle }) => (
          <>
            {showJumpToBottom ? <ScrollToBottomFab onClick={jumpToBottomSmooth} /> : null}
            <div
              ref={scrollContainerRef}
              onScroll={updateStickFromScroll}
              className="isolate relative z-0 min-h-0 min-w-0 flex-1 overflow-y-auto bg-[var(--background)] px-3 pb-6 sm:px-4"
              style={scrollSurfaceStyle}
            >
        <div
          className={`chat-message-list mx-auto flex w-full max-w-3xl flex-col${(streaming || showFrozenBubble) ? ` ${CHAT_STREAMING_THREAD_PB_CLASS}` : ""}`}
        >
          {messages.map((m) => {
            if (m.role === "user") {
              return (
                <div key={m.id} data-chat-measure-block="" className="chat-message-enter flex justify-end">
                  <UserMessageBubble
                    content={m.content}
                    attachmentsMeta={m.attachmentsMeta}
                    usePreviewParts={m.id.startsWith("temp-")}
                    previewAttachments={
                      m.id.startsWith("temp-")
                        ? parseAttachmentsMeta(m.attachmentsMeta ?? null)
                        : []
                    }
                  />
                </div>
              );
            }
            const rowMeta = parseResponseMeta(m.responseMeta);
            const streamInterrupted = readStreamInterrupted(rowMeta);
            const dbAssistantStreaming = rowMeta?.streaming === true;
            const drMeta = rowMeta?.deepResearch as { phase?: string; streaming?: boolean } | undefined;
            const drRowInFlight =
              typeof drMeta === "object" &&
              drMeta !== null &&
              (drMeta.phase === "in_progress" || drMeta.streaming === true);
            const isNormalLive = normalLiveMessageId === m.id;
            const isDrLive = drLiveMessageId === m.id;
            const hideAssistantCopyInfo =
              streaming &&
              !streamInterrupted &&
              (isNormalLive || isDrLive || dbAssistantStreaming || drRowInFlight);
            const liveAnswer =
              (isDrLive || isNormalLive) && streamText ? streamText : null;
            const frozenAnswer =
              !liveAnswer &&
              !m.content.trim() &&
              frozenStreamRef.current?.messageId === m.id
                ? frozenStreamRef.current.text
                : null;
            const answerContent = liveAnswer ?? frozenAnswer ?? m.content;
            const bridgedPostSearch = postSearchBridgeById[m.id];
            return (
              <ChatMessageRow
                key={m.id}
                message={m}
                displayModel={displayModel}
                streaming={streaming}
                isNormalLive={isNormalLive}
                isDrLive={isDrLive}
                hideAssistantCopyInfo={hideAssistantCopyInfo}
                regenerateMenuId={regenerateMenuId}
                webSearchEnabled={webSearchEnabled}
                infoMessageId={infoMessageId}
                answerContent={answerContent}
                answerStreaming={Boolean(liveAnswer)}
                streamOllamaRestarting={isNormalLive ? streamOllamaRestarting : null}
                bootingModel={bootingModel}
                deepResearchExecuteBooting={deepResearchExecuteBooting}
                streamSearch={isNormalLive ? streamSearch : null}
                streamSearchIntro={isNormalLive ? streamSearchIntro : null}
                streamDeepResearch={isDrLive ? streamDeepResearch : null}
                streamThinking={isNormalLive ? streamThinking : ""}
                streamThinkingBeforeSearch={isNormalLive ? streamThinkingBeforeSearch : null}
                streamPostSearchThinking={isNormalLive ? streamPostSearchThinking : null}
                bridgedPostSearchThinking={bridgedPostSearch?.post ?? null}
                bridgedPostSearchThinkingDurationMs={bridgedPostSearch?.durationMs ?? null}
                streamText={isNormalLive ? streamText : ""}
                streamThinkingDetailsOpen={streamThinkingDetailsOpen}
                streamPostThinkingDetailsOpen={streamPostThinkingDetailsOpen}
                streamSearchDetailsOpen={streamSearchDetailsOpen}
                streamCalibrationMessage={isNormalLive ? streamCalibrationMessage : null}
                streamPreSearchThinkingFrozenMs={streamPreSearchThinkingFrozenMsRef.current}
                streamPostSearchThinkingFrozenMs={streamPostSearchThinkingFrozenMsRef.current}
                onStreamThinkingDetailsToggle={setStreamThinkingDetailsOpen}
                onStreamPostThinkingDetailsToggle={setStreamPostThinkingDetailsOpen}
                onStreamSearchDetailsToggle={setStreamSearchDetailsOpen}
                onRegenerateMenuToggle={handleRegenerateMenuToggle}
                onRegenerateMenuClose={handleRegenerateMenuClose}
                onRunRegenerate={handleRunRegenerate}
                onInfoToggle={handleInfoToggle}
                onCopyError={setAlertMessage}
                onDeepResearchStart={handleDeepResearchStart}
                streamThinkingPreRef={isNormalLive ? streamThinkingPreRef : undefined}
              />
            );
          })}

          {(showFrozenBubble ||
            (streaming &&
              !normalBoundRowInView &&
              (streamOllamaRestarting ||
                (bootingModel && !deepResearchExecuteBooting) ||
                streamThinking.trim().length > 0 ||
                (streamText.length > 0 && !drLiveMessageId) ||
                streamSearch !== null ||
                (streamDeepResearch !== null && !drLiveMessageId)))) ? (
            <div data-chat-measure-block="" className="chat-message-enter">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="chat-assistant-model-name">{streamModelLabel}</span>
                </div>
                {streamOllamaRestarting ? (
                  <p className="chat-status-line">
                    <AiStatusShimmerText>{streamOllamaRestarting}</AiStatusShimmerText>
                  </p>
                ) : null}
                {!streamOllamaRestarting &&
                bootingModel &&
                  !deepResearchExecuteBooting &&
                  !streamSearch &&
                  !streamDeepResearch &&
                  !streamThinking.trim() &&
                  !(streamText.length > 0 && !drLiveMessageId) ? (
                  streamCalibrationMessage ? (
                    <details className="group chat-status-block">
                      <summary className="chat-status-summary !mt-0">
                        <AiStatusShimmerText>Calibrating model...</AiStatusShimmerText>
                        <ChevronSm className="shrink-0 text-[var(--muted)] transition group-open:rotate-180" />
                      </summary>
                      <div className="mt-2 max-w-md space-y-2 border-l border-[var(--sidebar-border)] pl-3 text-xs leading-relaxed text-[var(--muted)]">
                        <p className="text-[var(--foreground)]">
                          The system checks how much memory this model needs so it can set a safe context size,
                          this should only take a moment.
                        </p>
                        <p>
                          This step runs{" "}
                          <strong className="font-medium text-[var(--foreground)]">once per model</strong> on this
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
                {streamDeepResearch && !drLiveMessageId ? (
                  <DeepResearchPanel
                    streamOnly
                    persistPhase="awaiting_start"
                    planTitle={streamDeepResearch.planTitle ?? "Research plan"}
                    persistPlanItems={streamDeepResearch.planItems}
                    persistFindings={[]}
                    live={streamDeepResearch}
                    allowEditPlan={
                      streamDeepResearch.uiPhase === "awaiting_start" &&
                      Boolean(streamDeepResearch.assistantMessageId)
                    }
                    startDisabled={!streamDeepResearch.assistantMessageId}
                    onStartResearch={(() => {
                      const planAssistantId = streamDeepResearch.assistantMessageId;
                      return streamDeepResearch.uiPhase === "awaiting_start" && planAssistantId
                        ? (edited) => void runDeepResearchExecute(planAssistantId, edited)
                        : undefined;
                    })()}
                  />
                ) : null}
                {(() => {
                  const hasSearchFlow = Boolean(streamSearch || streamSearchIntro);
                  const { pre: preSearchThinking } = resolveLiveThinkingSegments(
                    streamThinking,
                    streamThinkingBeforeSearch,
                    hasSearchFlow
                  );
                  const postSearchThinking = resolvePostSearchThinkingFromSnapshot({
                    streamThinking,
                    streamThinkingBeforeSearch,
                    streamPostSearchThinking,
                    streamSearch,
                    streamSearchIntro,
                    streamText,
                  });
                  const introOrSearchStarted = Boolean(streamSearchIntro || streamSearch);
                  const raw = streamText || frozenStreamRef.current?.text || "";
                  let answerBody = raw;
                  if (streamSearchIntro && answerBody.startsWith(streamSearchIntro)) {
                    answerBody = answerBody.slice(streamSearchIntro.length).trimStart();
                  }

                  return (
                    <>
                      {hasSearchFlow ? (
                        <ThinkingDetailsBlock
                          text={preSearchThinking}
                          isLive
                          detailsOpen={streamThinkingDetailsOpen}
                          onToggle={setStreamThinkingDetailsOpen}
                          frozenMs={streamPreSearchThinkingFrozenMsRef.current}
                          answerHasStarted={introOrSearchStarted}
                          preRef={streamThinkingPreRef}
                        />
                      ) : (
                        <ThinkingDetailsBlock
                          text={preSearchThinking}
                          isLive
                          detailsOpen={streamThinkingDetailsOpen}
                          onToggle={setStreamThinkingDetailsOpen}
                          frozenMs={streamPreSearchThinkingFrozenMsRef.current}
                          answerHasStarted={Boolean(streamText.trim())}
                          preRef={streamThinkingPreRef}
                        />
                      )}
                      {streamSearch ? (
                        <LiveSearchPanel
                          streamSearch={streamSearch}
                          detailsOpen={streamSearchDetailsOpen}
                          onToggle={setStreamSearchDetailsOpen}
                          statusIntro={streamSearchIntro}
                          showStatusIntro={Boolean(
                            streamSearchIntro &&
                              (streamSearch.status === "running" ||
                                !hasSubstantiveAnswerContent(answerBody))
                          )}
                        />
                      ) : null}
                      {hasSearchFlow &&
                      streamSearch &&
                      streamSearch.status !== "running" ? (
                        <ThinkingDetailsBlock
                          text={postSearchThinking}
                          isLive
                          keepVisible
                          detailsOpen={streamPostThinkingDetailsOpen}
                          onToggle={setStreamPostThinkingDetailsOpen}
                          frozenMs={streamPostSearchThinkingFrozenMsRef.current}
                          answerHasStarted={hasSubstantiveAnswerContent(answerBody)}
                          pending={
                            !postSearchThinking &&
                            !hasSubstantiveAnswerContent(answerBody)
                          }
                        />
                      ) : null}
                      {answerBody || showFrozenBubble ? (
                        <div className="chat-assistant-content min-w-0">
                          {answerBody ? (
                            <LazyChatMarkdown
                              content={answerBody}
                              streaming={Boolean(streamText)}
                            />
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  );
                })()}
              </div>
            </div>
          ) : null}
        </div>
      </div>
          </>
        )}
      </ChatTopMeasureShell>

      <ChatComposerSection
        aboveComposer={
          memoryComposer.phase !== "idle" ? (
            <MemoryComposerPrompt
              phase={memoryComposer.phase}
              content={memoryComposer.phase === "proposal" ? memoryComposer.content : undefined}
              onDeny={dismissMemoryComposer}
              onApprove={
                memoryComposer.phase === "proposal"
                  ? () => void handleMemoryApprove(memoryComposer.content)
                  : undefined
              }
            />
          ) : null
        }
        pendingFiles={pendingFiles}
        onRemovePending={(id) => setPendingFiles((x) => x.filter((y) => y.id !== id))}
        attachmentDisabled={streaming}
        input={input}
        onInputChange={setInput}
        onPaste={(e) => {
          const files = filesFromClipboard(e.clipboardData);
          if (!files.length) return;
          e.preventDefault();
          appendPendingFilesFromList(files);
        }}
        onSend={send}
        model={model}
        layoutResetKey={layoutResetKey}
        fileInputRef={fileInputRef}
        onPickFiles={onPickFiles}
        plusMenuRef={plusMenuRef}
        plusMenuOpen={plusMenuOpen}
        onPlusMenuToggle={() => setPlusMenuOpen((o) => !o)}
        webSearchEnabled={webSearchEnabled}
        armWebSearchMode={armWebSearchMode}
        armDeepResearch={armDeepResearch}
        onArmWebSearchModeChange={(next) => {
          setArmWebSearchMode(next);
          if (next) setArmDeepResearch(false);
        }}
        onArmDeepResearchChange={(next) => {
          setArmDeepResearch(next);
          if (next) setArmWebSearchMode(null);
        }}
        onPlusMenuClose={() => setPlusMenuOpen(false)}
        streaming={streaming}
        onStopStreaming={stopStreaming}
        canSend={canSend}
      />
      </FileDropZone>
      <ConfirmModal
        open={!!ejectConfirmName}
        title="Unload model"
        message={
          ejectConfirmName ? `Unload model "${ejectConfirmName}" from memory?` : ""
        }
        confirmLabel="Unload"
        onCancel={() => setEjectConfirmName(null)}
        onConfirm={async () => {
          const n = ejectConfirmName;
          setEjectConfirmName(null);
          if (n) await performEject(n);
        }}
      />
      <AlertModal
        open={!!alertMessage}
        message={alertMessage ?? ""}
        onClose={() => setAlertMessage(null)}
      />
      <AlertModal
        open={!!repetitionNotice}
        title={repetitionNotice?.title ?? "Notice"}
        message={repetitionNotice?.message ?? ""}
        variant="caution"
        onClose={() => setRepetitionNotice(null)}
      />
    </div>
  );
}
