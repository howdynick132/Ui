"use client";

import { AiStatusRingSpinner } from "@/components/AiStatusScan";
import { useRouter } from "next/navigation";
import type { ChangeEvent, ClipboardEvent, Dispatch, RefObject, SetStateAction } from "react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useChatComposer, useComposerLayoutResetter } from "@/lib/chat-composer-autosize";
import { ChatComposerFrame } from "@/components/ChatComposerFrame";
import { ComposerPlusMenu } from "@/components/chat/ComposerPlusMenu";
import { ComposerToolChips } from "@/components/chat/ComposerToolChips";
import { FileDropZone } from "@/components/FileDropZone";
import {
  fileToAttachment,
  filesFromClipboard,
  formatApiError,
  type ApiErrorBody,
  type AttachmentPayload,
  MAX_ATTACHMENT_BYTES,
} from "@/lib/chat-client";
import { GetModelsModal } from "@/components/GetModelsModal";
import { storePendingFirstSend } from "@/lib/pending-first-send";
import { useShellUser } from "@/contexts/shell-user-context";
import { useUserSettingsContext } from "@/contexts/user-settings-context";
import { ChatTopMeasureShell } from "@/components/ChatTopChrome";
import { MobileNavMenuButton } from "@/components/MobileNavMenuButton";
import { ModelPicker, type ModelRow } from "@/components/ModelPicker";
import { AlertModal, ConfirmModal } from "@/components/UiModal";
import { readResponseJson } from "@/lib/read-response-json";
import { resolvePickedModelName } from "@/lib/resolve-picked-model-name";
import { pickRandomSuggestions, SUGGESTION_POOL } from "@/lib/suggested-prompts";

type PendingFile = { id: string; file: File };

const SUGGESTION_SLOT_KEYS = [0, 1, 2] as const;

function SendArrowIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M5 12h14m-6-6l6 6-6 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type LandingComposerPillProps = {
  fileInputRef: RefObject<HTMLInputElement | null>;
  pendingFiles: PendingFile[];
  onRemovePending: (id: string) => void;
  starting: boolean;
  modelTrim: string;
  input: string;
  setInput: (v: string) => void;
  onPickFiles: (e: ChangeEvent<HTMLInputElement>) => void;
  onStartChat: () => void | Promise<void>;
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  webSearchEnabled: boolean;
  armWebSearchMode: import("@/lib/web-search-mode").ArmWebSearchMode;
  setArmWebSearchMode: Dispatch<
    SetStateAction<import("@/lib/web-search-mode").ArmWebSearchMode>
  >;
  armDeepResearch: boolean;
  setArmDeepResearch: Dispatch<SetStateAction<boolean>>;
  layoutResetKey: number;
};

function LandingComposerPill({
  fileInputRef,
  pendingFiles,
  onRemovePending,
  starting,
  modelTrim,
  input,
  setInput,
  onPickFiles,
  onStartChat,
  onPaste,
  webSearchEnabled,
  armWebSearchMode,
  setArmWebSearchMode,
  armDeepResearch,
  setArmDeepResearch,
  layoutResetKey,
}: LandingComposerPillProps) {
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const plusMenuRef = useRef<HTMLDivElement>(null);
  const forceExpanded = Boolean(armWebSearchMode) || armDeepResearch;
  const { textareaRef, expanded, textareaScrollY, shellRef } = useChatComposer(input, {
    forceExpanded,
    layoutResetKey,
  });
  const canSend =
    Boolean(modelTrim) && (input.trim().length > 0 || pendingFiles.length > 0);

  useEffect(() => {
    if (!plusMenuOpen) return;
    function onDoc(e: MouseEvent) {
      if (plusMenuRef.current?.contains(e.target as Node)) return;
      setPlusMenuOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [plusMenuOpen]);

  const placeholder =
    armWebSearchMode === "detailed"
      ? "Detailed web search"
      : armWebSearchMode === "normal"
        ? "Search the web"
        : armDeepResearch
      ? "Describe what to research"
      : starting
        ? "Starting chat..."
        : "How can I help you today?";

  const plusButtonClass =
    "composer-plus-btn composer-landing-plus flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--foreground)] hover:bg-[var(--surface-hover)] disabled:opacity-40";

  const rightTools = starting ? (
    <div
      className="composer-landing-send flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--muted)] text-[var(--background)]"
      title="Creating chat..."
      aria-hidden
    >
      <AiStatusRingSpinner className="h-[18px] w-[18px]" />
    </div>
  ) : (
    <button
      type="button"
      onClick={() => void onStartChat()}
      disabled={!canSend}
      className={`composer-landing-send flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
        canSend ? "composer-landing-send--active" : "composer-landing-send--idle"
      }`}
      title="Send"
    >
      <SendArrowIcon className="h-[18px] w-[18px]" />
    </button>
  );

  return (
    <ChatComposerFrame
      variant="landing"
      shellRef={shellRef}
      expanded={expanded}
      pendingFiles={pendingFiles}
      onRemovePending={onRemovePending}
      attachmentDisabled={starting}
      leading={
        <>
          <ComposerPlusMenu
            plusMenuRef={plusMenuRef}
            fileInputRef={fileInputRef}
            plusMenuOpen={plusMenuOpen}
            onPlusMenuToggle={() => setPlusMenuOpen((o) => !o)}
            onPlusMenuClose={() => setPlusMenuOpen(false)}
            onPickFiles={onPickFiles}
            disabled={starting || !modelTrim}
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
            plusButtonClassName={plusButtonClass}
          />
          <ComposerToolChips
            webSearchEnabled={webSearchEnabled}
            armWebSearchMode={armWebSearchMode}
            armDeepResearch={armDeepResearch}
            onArmWebSearchModeChange={setArmWebSearchMode}
            onArmDeepResearchChange={setArmDeepResearch}
          />
        </>
      }
      trailing={rightTools}
      primary={
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (!starting) void onStartChat();
            }
          }}
          rows={1}
          placeholder={placeholder}
          disabled={starting || !modelTrim}
          className={`composer-textarea m-0 w-full resize-none bg-transparent text-base text-[var(--foreground)] outline-none placeholder:text-[var(--muted)] disabled:opacity-50 ${textareaScrollY ? "overflow-y-auto" : "overflow-y-hidden"}`}
        />
      }
    />
  );
}

export function ChatLanding() {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [model, setModel] = useState("");
  const [models, setModels] = useState<ModelRow[]>([]);
  const [loadedNames, setLoadedNames] = useState<string[]>([]);
  const [userDefaultModel, setUserDefaultModel] = useState<string | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [ejectingModelName, setEjectingModelName] = useState<string | null>(null);
  const [ejectConfirmName, setEjectConfirmName] = useState<string | null>(null);
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [suggestedPicks, setSuggestedPicks] = useState<string[]>([]);
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [armWebSearchMode, setArmWebSearchMode] =
    useState<import("@/lib/web-search-mode").ArmWebSearchMode>(null);
  const [armDeepResearch, setArmDeepResearch] = useState(false);
  const [getModelsOpen, setGetModelsOpen] = useState(false);
  const [catalogReady, setCatalogReady] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { resetLayout, layoutResetKey } = useComposerLayoutResetter();
  const shellUser = useShellUser();
  const settingsCtx = useUserSettingsContext();
  const showSuggestions = settingsCtx?.settings?.suggestedPrompts !== false;

  useEffect(() => {
    if (showSuggestions) {
      setSuggestedPicks(pickRandomSuggestions(SUGGESTION_POOL, 3));
    } else {
      setSuggestedPicks([]);
    }
  }, [showSuggestions]);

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
  }, []);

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
    setModels(catalog);
    setLoadedNames(mj.loadedNames ?? []);
    const resolvedDefault = mj.userDefaultModel ?? null;
    setUserDefaultModel(resolvedDefault);
    setModel((prev) => resolvePickedModelName(catalog, prev, resolvedDefault));
    if (modRes.ok) setModelsError(null);
    else setModelsError(mj.error ?? mj.detail ?? "Models unavailable");
    setCatalogReady(true);
  }, []);

  const onPickerCatalogRefresh = useCallback(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  useEffect(() => {
    if (!ejectingModelName) return;
    if (!loadedNames.includes(ejectingModelName)) {
      setEjectingModelName(null);
    }
  }, [loadedNames, ejectingModelName]);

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
      await refreshCatalog();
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

  async function startChat() {
    const text = input.trim();
    if ((!text && pendingFiles.length === 0) || starting) return;
    if (!model.trim()) {
      setAlertMessage("Select a model first.");
      return;
    }

    let attachments: AttachmentPayload[] | undefined;
    try {
      attachments =
        pendingFiles.length > 0
          ? await Promise.all(pendingFiles.map((p) => fileToAttachment(p.file)))
          : undefined;
    } catch (e) {
      setAlertMessage(e instanceof Error ? e.message : "Could not read attachments.");
      return;
    }

    setStarting(true);
    try {
      const cr = await fetch("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: model.trim(),
          title: model.trim(),
        }),
      });
      if (!cr.ok) {
        const j = (await cr.json().catch(() => ({}))) as ApiErrorBody;
        setAlertMessage(formatApiError(j, "Could not start chat"));
        return;
      }
      const created = (await cr.json()) as { chat?: { id: string } };
      const id = created.chat?.id;
      if (!id) {
        setAlertMessage("Invalid response");
        return;
      }

      const useDr = webSearchEnabled && armDeepResearch;
      const useWs = webSearchEnabled && armWebSearchMode != null && !useDr;
      const wsMode = armWebSearchMode ?? undefined;
      setArmWebSearchMode(null);
      setArmDeepResearch(false);

      storePendingFirstSend(id, {
        v: 1,
        content: text,
        attachments,
        ...(useDr
          ? { deepResearch: true }
          : useWs
            ? { webSearch: true, ...(wsMode ? { webSearchMode: wsMode } : {}) }
            : {}),
      });

      router.prefetch(`/chat/${id}`);
      setInput("");
      setPendingFiles([]);
      resetLayout();
      window.dispatchEvent(new Event("chats:refresh"));
      startTransition(() => {
        router.push(`/chat/${id}`);
      });
    } catch (e) {
      setAlertMessage(e instanceof Error ? e.message : "Request failed");
      window.dispatchEvent(new Event("chats:refresh"));
    } finally {
      setStarting(false);
    }
  }

  function handleComposerPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = filesFromClipboard(e.clipboardData);
    if (!files.length) return;
    e.preventDefault();
    appendPendingFilesFromList(files);
  }

  const noInstalledModels = catalogReady && models.length === 0;
  const showDownloadHero = noInstalledModels && shellUser;
  const displayModel = showDownloadHero
    ? "Download a model to get started"
    : model.trim() || "Select a model";
  const modelTrim = model.trim();

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-[var(--background)]">
      <FileDropZone
        enabled={Boolean(model.trim()) && !starting}
        onFilesDropped={(dt) => appendPendingFilesFromList(dt)}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      >
        <ChatTopMeasureShell
          layoutKey={`${model}|${displayModel}|${String(starting)}|${models.length}|${userDefaultModel ?? ""}|${String(ejectingModelName ?? "")}|${modelsError ?? ""}|${String(catalogReady)}|${String(!!showDownloadHero)}`}
          left={
            <div className="flex min-w-0 items-center gap-2 sm:gap-4">
              <MobileNavMenuButton />
              <ModelPicker
                value={model}
                onChange={setModel}
                models={models}
                loadedNames={loadedNames}
                error={modelsError}
                userDefaultModel={userDefaultModel}
                onEjectRequest={(name) => setEjectConfirmName(name)}
                ejectingModelName={ejectingModelName}
                loadingModelName={null}
                onDefaultSaved={(name) => setUserDefaultModel(name || null)}
                onCatalogRefresh={onPickerCatalogRefresh}
              />
            </div>
          }
        >
          {({ scrollSurfaceStyle }) => (
            <div
              className="isolate relative z-0 min-h-0 min-w-0 flex-1 overflow-y-auto bg-[var(--background)] px-4"
              style={scrollSurfaceStyle}
            >
          <div className="flex min-h-full min-w-0 flex-col justify-center py-10 sm:py-14">
            <div className="mx-auto w-full max-w-3xl text-center">
              {showDownloadHero ? (
                <div className="flex w-full flex-col items-center justify-center gap-4">
                  <h1 className="page-display-title">{displayModel}</h1>
                  <button
                    type="button"
                    onClick={() => setGetModelsOpen(true)}
                    className="w-full max-w-md rounded-2xl border border-[var(--sidebar-border)] bg-[var(--panel)] px-4 py-3.5 text-sm font-semibold text-[var(--foreground)] shadow-[0_2px_12px_-4px_rgba(0,0,0,0.45)] ring-1 ring-inset ring-white/[0.06] transition hover:bg-[var(--surface-hover)]"
                  >
                    Download models
                  </button>
                </div>
              ) : (
                <h1 className="page-display-title">What can I help with?</h1>
              )}
              <div className="mt-8 w-full text-left">
                <LandingComposerPill
                  fileInputRef={fileInputRef}
                  pendingFiles={pendingFiles}
                  onRemovePending={(rid) => setPendingFiles((x) => x.filter((y) => y.id !== rid))}
                  starting={starting}
                  modelTrim={modelTrim}
                  input={input}
                  setInput={setInput}
                  onPickFiles={onPickFiles}
                  onStartChat={startChat}
                  onPaste={handleComposerPaste}
                  webSearchEnabled={webSearchEnabled}
                  armWebSearchMode={armWebSearchMode}
                  setArmWebSearchMode={setArmWebSearchMode}
                  armDeepResearch={armDeepResearch}
                  setArmDeepResearch={setArmDeepResearch}
                  layoutResetKey={layoutResetKey}
                />
              </div>
              {showSuggestions ? (
                <div className="landing-suggestions mt-6 w-full">
                  <div className="landing-suggestions-label">Suggested</div>
                  <ul className="landing-suggestions-list" aria-busy={suggestedPicks.length < 3}>
                    {SUGGESTION_SLOT_KEYS.map((slot) => {
                      const st = suggestedPicks[slot] ?? "";
                      return (
                        <li key={slot}>
                          <button
                            type="button"
                            disabled={!modelTrim || !st || starting}
                            onClick={() => {
                              if (st) setInput(st);
                            }}
                            className="suggestion-chip disabled:opacity-40"
                          >
                            {st || <span className="text-transparent select-none">&#8203;</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
            </div>
          )}
        </ChatTopMeasureShell>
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
      <GetModelsModal
        open={getModelsOpen}
        onClose={() => setGetModelsOpen(false)}
        onCatalogRefresh={onPickerCatalogRefresh}
        installedModelNames={models.map((m) => m.name)}
        onModelDeleted={(name) => {
          if (model.trim() === name.trim()) setModel("");
        }}
      />
    </div>
  );
}
