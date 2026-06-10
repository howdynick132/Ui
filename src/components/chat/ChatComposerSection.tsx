"use client";

import { ChatComposerFrame } from "@/components/ChatComposerFrame";
import { ComposerPlusMenu } from "@/components/chat/ComposerPlusMenu";
import { ComposerToolChips } from "@/components/chat/ComposerToolChips";
import { SendArrowIcon } from "@/components/ui/ComposerIcons";
import { useChatComposer } from "@/lib/chat-composer-autosize";
import type { ArmWebSearchMode } from "@/lib/web-search-mode";
import type { ReactNode, RefObject } from "react";

/** Gray ring, white inner disc, dark square — composer stop control. */
function ComposerStopGlyph() {
  return (
    <span className="pointer-events-none flex items-center justify-center" aria-hidden>
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white">
        <span className="h-[7px] w-[7px] rounded-[2px] bg-[var(--background)]" />
      </span>
    </span>
  );
}

export type ChatComposerSectionProps = {
  pendingFiles: { id: string; file: File }[];
  onRemovePending: (id: string) => void;
  attachmentDisabled: boolean;
  input: string;
  onInputChange: (value: string) => void;
  onPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onSend: () => void;
  model: string;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onPickFiles: (e: React.ChangeEvent<HTMLInputElement>) => void;
  plusMenuRef: RefObject<HTMLDivElement | null>;
  plusMenuOpen: boolean;
  onPlusMenuToggle: () => void;
  webSearchEnabled: boolean;
  armWebSearchMode: ArmWebSearchMode;
  armDeepResearch: boolean;
  onArmWebSearchModeChange: (next: ArmWebSearchMode) => void;
  onArmDeepResearchChange: (next: boolean) => void;
  onPlusMenuClose: () => void;
  streaming: boolean;
  onStopStreaming: () => void;
  canSend: boolean;
  layoutResetKey?: number;
  aboveComposer?: ReactNode;
};

export function ChatComposerSection({
  pendingFiles,
  onRemovePending,
  attachmentDisabled,
  input,
  onInputChange,
  onPaste,
  onSend,
  model,
  fileInputRef,
  onPickFiles,
  plusMenuRef,
  plusMenuOpen,
  onPlusMenuToggle,
  webSearchEnabled,
  armWebSearchMode,
  armDeepResearch,
  onArmWebSearchModeChange,
  onArmDeepResearchChange,
  onPlusMenuClose,
  streaming,
  onStopStreaming,
  canSend,
  layoutResetKey = 0,
  aboveComposer,
}: ChatComposerSectionProps) {
  const forceExpanded = Boolean(armWebSearchMode) || armDeepResearch;
  const { textareaRef, expanded, textareaScrollY, shellRef } = useChatComposer(input, {
    forceExpanded,
    layoutResetKey,
  });

  const placeholder = armWebSearchMode === "detailed"
    ? "Detailed web search"
    : armWebSearchMode === "normal"
      ? "Search the web"
      : armDeepResearch
      ? "Describe what to research"
      : model.trim()
        ? "How can I help you today?"
        : "Select a model...";

  const sendControl = streaming ? (
    <button
      type="button"
      title="Stop generating"
      aria-label="Stop generating"
      onClick={onStopStreaming}
      className="composer-round-button flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--popover-hover)] hover:bg-[var(--surface-hover)] active:bg-[var(--popover)]"
    >
      <ComposerStopGlyph />
    </button>
  ) : (
    <button
      type="button"
      onClick={() => void onSend()}
      disabled={!canSend}
      className={`composer-round-button flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--background)] ${
        canSend
          ? "bg-[var(--foreground)] hover:bg-[var(--accent-muted)]"
          : "cursor-not-allowed bg-[var(--muted)] opacity-40"
      }`}
    >
      <SendArrowIcon className="h-[18px] w-[18px]" />
    </button>
  );

  return (
    <div className="shrink-0 bg-[var(--background)] px-3 py-4 sm:px-4">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
        {aboveComposer}
        <ChatComposerFrame
          shellRef={shellRef}
          expanded={expanded}
          pendingFiles={pendingFiles}
          onRemovePending={onRemovePending}
          attachmentDisabled={attachmentDisabled}
          leading={
            <>
              <ComposerPlusMenu
                plusMenuRef={plusMenuRef}
                fileInputRef={fileInputRef}
                plusMenuOpen={plusMenuOpen}
                onPlusMenuToggle={onPlusMenuToggle}
                onPlusMenuClose={onPlusMenuClose}
                onPickFiles={onPickFiles}
                disabled={!model.trim()}
                webSearchEnabled={webSearchEnabled}
                armWebSearchMode={armWebSearchMode}
                armDeepResearch={armDeepResearch}
                onArmWebSearchModeChange={onArmWebSearchModeChange}
                onArmDeepResearchChange={onArmDeepResearchChange}
              />
              <ComposerToolChips
                webSearchEnabled={webSearchEnabled}
                armWebSearchMode={armWebSearchMode}
                armDeepResearch={armDeepResearch}
                onArmWebSearchModeChange={onArmWebSearchModeChange}
                onArmDeepResearchChange={onArmDeepResearchChange}
              />
            </>
          }
          trailing={sendControl}
          primary={
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => onInputChange(e.target.value)}
              onPaste={onPaste}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (streaming) return;
                  void onSend();
                }
              }}
              placeholder={placeholder}
              disabled={!model.trim()}
              className={`composer-textarea m-0 w-full resize-none bg-transparent text-base text-[var(--foreground)] outline-none placeholder:text-[var(--muted)] disabled:opacity-50 ${textareaScrollY ? "overflow-y-auto" : "overflow-y-hidden"}`}
            />
          }
        />
      </div>
    </div>
  );
}
