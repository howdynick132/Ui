"use client";

import { AiStatusRingSpinner } from "@/components/AiStatusScan";
import type { ChangeEvent, ClipboardEvent } from "react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ChatComposerFrame } from "@/components/ChatComposerFrame";
import { ComposerPlusMenu } from "@/components/chat/ComposerPlusMenu";
import { ComposerToolChips } from "@/components/chat/ComposerToolChips";
import {
  fileToAttachment,
  filesFromClipboard,
  formatApiError,
  type ApiErrorBody,
  type AttachmentPayload,
  MAX_ATTACHMENT_BYTES,
} from "@/lib/chat-client";
import { ModelPicker, type ModelRow } from "@/components/ModelPicker";
import { AlertModal, ConfirmModal } from "@/components/UiModal";
import { useChatComposer, useComposerLayoutResetter } from "@/lib/chat-composer-autosize";
import { storePendingFirstSend } from "@/lib/pending-first-send";
import { readResponseJson } from "@/lib/read-response-json";
import { resolvePickedModelName } from "@/lib/resolve-picked-model-name";

type PendingFile = { id: string; file: File };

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

export function ProjectWorkspaceComposer({ projectId }: { projectId: string }) {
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
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [armWebSearchMode, setArmWebSearchMode] =
    useState<import("@/lib/web-search-mode").ArmWebSearchMode>(null);
  const [armDeepResearch, setArmDeepResearch] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const plusMenuRef = useRef<HTMLDivElement>(null);
  const { resetLayout, layoutResetKey } = useComposerLayoutResetter();
  const forceExpanded = Boolean(armWebSearchMode) || armDeepResearch;

  const { textareaRef, expanded, textareaScrollY, shellRef } = useChatComposer(input, {
    forceExpanded,
    layoutResetKey,
  });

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
  }, []);

  const onPickerCatalogRefresh = useCallback(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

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

  useEffect(() => {
    if (!ejectingModelName) return;
    if (!loadedNames.includes(ejectingModelName)) {
      setEjectingModelName(null);
    }
  }, [loadedNames, ejectingModelName]);

  useEffect(() => {
    if (!plusMenuOpen) return;
    function onDoc(e: MouseEvent) {
      if (plusMenuRef.current?.contains(e.target as Node)) return;
      setPlusMenuOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [plusMenuOpen]);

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

  function onPickFiles(e: ChangeEvent<HTMLInputElement>) {
    const list = e.target.files;
    if (!list?.length) return;
    appendPendingFilesFromList(list);
    e.target.value = "";
  }

  function handleComposerPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = filesFromClipboard(e.clipboardData);
    if (!files.length) return;
    e.preventDefault();
    appendPendingFilesFromList(files);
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
      await refreshCatalog();
    } catch {
      setEjectingModelName(null);
    }
  }

  const modelTrim = model.trim();

  async function startChat() {
    const text = input.trim();
    if ((!text && pendingFiles.length === 0) || starting) return;
    if (!modelTrim) {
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
      const titleText =
        text.split(/\r?\n/)[0]?.trim().slice(0, 80) ||
        pendingFiles[0]?.file.name.slice(0, 80) ||
        (modelTrim ? modelTrim : "New chat");
      const cr = await fetch("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: modelTrim,
          title: titleText,
          projectId,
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

      window.dispatchEvent(new Event("chats:refresh"));
      setInput("");
      setPendingFiles([]);
      resetLayout();
      startTransition(() => {
        router.push(`/projects/${projectId}/chat/${id}`);
      });
    } catch (e) {
      setAlertMessage(e instanceof Error ? e.message : "Request failed");
      window.dispatchEvent(new Event("chats:refresh"));
    } finally {
      setStarting(false);
    }
  }

  const canSend = modelTrim && (input.trim().length > 0 || pendingFiles.length > 0);

  const placeholder =
    armWebSearchMode === "detailed"
      ? "Detailed web search"
      : armWebSearchMode === "normal"
        ? "Search the web"
        : armDeepResearch
      ? "Describe what to research"
      : starting
        ? "Starting chat..."
        : modelTrim
          ? "Send a Message"
          : "Select a model...";

  const modelPickerControl = (
    <div className="composer-model-picker flex min-w-0 flex-col items-end">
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
        disabled={starting}
      />
    </div>
  );

  const sendControl = starting ? (
    <div
      className="composer-round-button flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--popover-hover)] text-[var(--muted)]"
      title="Creating chat..."
      aria-hidden
    >
      <AiStatusRingSpinner className="h-5 w-5" />
    </div>
  ) : (
    <button
      type="button"
      onClick={() => void startChat()}
      disabled={!canSend}
      className={`composer-round-button flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--background)] ${
        canSend ? "bg-[var(--foreground)] hover:bg-[var(--accent-muted)]" : "cursor-not-allowed bg-[var(--muted)] opacity-40"
      }`}
      title="Send"
    >
      <SendArrowIcon />
    </button>
  );

  return (
    <>
      <ChatComposerFrame
        shellRef={shellRef}
        expanded={expanded}
        pendingFiles={pendingFiles}
        onRemovePending={(rid) => setPendingFiles((x) => x.filter((y) => y.id !== rid))}
        attachmentDisabled={starting}
        variant="project"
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
        trailing={
          <>
            {modelPickerControl}
            {sendControl}
          </>
        }
        primary={
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={handleComposerPaste}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (!starting) void startChat();
              }
            }}
            rows={1}
            placeholder={placeholder}
            disabled={starting || !modelTrim}
            className={`composer-textarea m-0 w-full resize-none bg-transparent text-base text-[var(--foreground)] outline-none placeholder:text-[var(--muted)] disabled:opacity-50 ${textareaScrollY ? "overflow-y-auto" : "overflow-y-hidden"}`}
          />
        }
      />

      <ConfirmModal
        open={!!ejectConfirmName}
        title="Unload model"
        message={ejectConfirmName ? `Unload model "${ejectConfirmName}" from memory?` : ""}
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
    </>
  );
}
