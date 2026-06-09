"use client";

import { ChatRoom } from "@/components/ChatRoom";

/**
 * Client boundary for `/chat/[chatId]`. The page is an RSC; this gate keeps the
 * heavy chat UI in the client tree. We import `ChatRoom` directly (not `dynamic`)
 * so the first navigation from `/chat` does not show an empty loading shell while
 * a separate lazy chunk downloads — that looked like a missing composer and a
 * blank / greyed header.
 */
export function ChatRoomGate({
  chatId,
  projectBackHref,
  projectBackLabel,
}: {
  chatId: string;
  /** When set (e.g. `/projects/[id]`), 404 navigates here and the header shows back to the project. */
  projectBackHref?: string;
  projectBackLabel?: string;
}) {
  return (
    <ChatRoom
      chatId={chatId}
      projectBackHref={projectBackHref}
      projectBackLabel={projectBackLabel}
    />
  );
}
