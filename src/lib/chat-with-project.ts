import prisma from "@/lib/prisma";
import { hasActiveStream } from "@/lib/stream-registry";

export type ChatProjectSummary = { id: string; name: string } | null;

export async function loadProjectSummaryForChat(
  projectId: string | null,
  userId: string
): Promise<ChatProjectSummary> {
  if (!projectId) return null;
  return prisma.project.findFirst({
    where: { id: projectId, userId },
    select: { id: true, name: true },
  });
}

/** JSON-safe chat row for API responses (dates as ISO strings handled by Response.json). */
export async function serializeChatForClient(
  chat: {
    id: string;
    title: string;
    model: string;
    createdAt: Date;
    updatedAt: Date;
    projectId: string | null;
  },
  userId: string,
  options?: { includeStreamActive?: boolean }
) {
  const project = await loadProjectSummaryForChat(chat.projectId, userId);
  return {
    id: chat.id,
    title: chat.title,
    model: chat.model,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    projectId: chat.projectId,
    project,
    ...(options?.includeStreamActive !== false
      ? { streamActive: hasActiveStream(chat.id) }
      : {}),
  };
}
