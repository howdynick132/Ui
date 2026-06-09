import type { AttachmentPayload } from "@/lib/chat-client";
import type { WebSearchMode } from "@/lib/web-search-mode";

export const PENDING_FIRST_SEND_VERSION = 1 as const;

export type PendingFirstSendPayload = {
  v: typeof PENDING_FIRST_SEND_VERSION;
  content: string;
  attachments?: AttachmentPayload[];
  /** First message from landing with web search armed */
  webSearch?: boolean;
  webSearchMode?: WebSearchMode;
  /** First message from landing with Research armed */
  deepResearch?: boolean;
};

export function pendingFirstSendStorageKey(chatId: string): string {
  return `chat-pending-first-send:${chatId}`;
}

export function storePendingFirstSend(chatId: string, payload: PendingFirstSendPayload): void {
  try {
    sessionStorage.setItem(pendingFirstSendStorageKey(chatId), JSON.stringify(payload));
  } catch {
    /* quota or private mode — thread opens without auto-send */
  }
}

/** Read and remove. Returns null if missing or invalid. */
export function takePendingFirstSend(chatId: string): PendingFirstSendPayload | null {
  if (typeof sessionStorage === "undefined") return null;
  const key = pendingFirstSendStorageKey(chatId);
  const raw = sessionStorage.getItem(key);
  if (!raw) return null;
  sessionStorage.removeItem(key);
  try {
    const p = JSON.parse(raw) as PendingFirstSendPayload;
    if (p.v !== PENDING_FIRST_SEND_VERSION || typeof p.content !== "string") return null;
    return p;
  } catch {
    return null;
  }
}
