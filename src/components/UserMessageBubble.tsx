"use client";

import { UserAttachmentChips } from "@/components/UserAttachmentChips";
import {
  parseAttachmentsMeta,
  userMessageBodyForDisplay,
  type StoredAttachmentMeta,
} from "@/lib/attachment-display";
import { effectiveMimeFromParts } from "@/lib/chat-client";

function isDetachableSentImage(a: StoredAttachmentMeta): boolean {
  const mime = effectiveMimeFromParts(a.name, a.mimeType);
  return mime.startsWith("image/") && Boolean(a.data?.trim());
}

type Props = {
  /** Raw stored message (may include inlined ### file sections). */
  content: string;
  /** JSON from DB; used when `usePreviewParts` is false. */
  attachmentsMeta?: string | null;
  /** Landing / optimistic: attachment list alongside raw user text. */
  previewAttachments?: StoredAttachmentMeta[];
  /** When true, `content` is user-typed only; use `previewAttachments` for chips. */
  usePreviewParts?: boolean;
  className?: string;
};

export function UserMessageBubble({
  content,
  attachmentsMeta,
  previewAttachments = [],
  usePreviewParts = false,
  className = "",
}: Props) {
  const meta = usePreviewParts ? previewAttachments : parseAttachmentsMeta(attachmentsMeta ?? null);
  const body = usePreviewParts ? content.trim() : userMessageBodyForDisplay(content, meta);
  const detachedImages = meta.filter(isDetachableSentImage);
  const bubbleMeta = meta.filter((a) => !isDetachableSentImage(a));
  const showDetached = detachedImages.length > 0;
  const showBubbleChips = bubbleMeta.length > 0;
  const showText = body.length > 0;

  if (!showDetached && !showBubbleChips && !showText) return null;

  const bubbleBase =
    "chat-user-message bg-[var(--user-bubble-bg)] text-[var(--user-bubble-fg)]";
  /** Under a detached image: narrow pill hugging content, right-aligned with the image block. */
  const bubbleIsPill = showDetached && (showBubbleChips || showText);
  const bubbleClasses = bubbleIsPill
    ? `${bubbleBase} w-fit max-w-full self-end rounded-full px-4 py-2.5`
    : `${bubbleBase} rounded-2xl px-4 py-3`;

  return (
    <div className={`flex max-w-[min(100%,85%)] flex-col items-stretch gap-2 ${className}`}>
      {showDetached ? <UserAttachmentChips items={detachedImages} variant="detached" /> : null}
      {showBubbleChips || showText ? (
        <div className={bubbleClasses}>
          {showBubbleChips ? <UserAttachmentChips items={bubbleMeta} variant="inBubble" /> : null}
          {showText ? <p className="m-0 whitespace-pre-wrap">{body}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
