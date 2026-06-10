import type { User } from "@prisma/client";
import prisma from "@/lib/prisma";
import { getOrCreateAppConfig } from "@/lib/app-config";
import type { OllamaChatMessage } from "@/lib/ollama";
import { buildUserPreferenceAddendum } from "@/lib/user-preference-prompt";

const MEMORY_FETCH_LIMIT = 50;

/** Injected at the top of every stacked system prompt at request time. */
export function formatCurrentDateTimeForSystemPrompt(
  now: Date = new Date(),
  timeZoneOverride?: string | null
): string {
  const timeZone =
    timeZoneOverride?.trim() ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    "UTC";
  const human = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  }).format(now);
  return `Current date and time (${timeZone}): ${human}. ISO 8601 (UTC): ${now.toISOString()}.`;
}

/** Loaded for project chats; name + description give baseline context even without instructions. */
export type ProjectWorkspaceForPrompt = {
  name: string;
  description: string;
  instructions: string | null;
};

export type SystemStackOptions = {
  /** Layered after user base prompt, before memories. Only for chats inside a project. */
  projectWorkspace?: ProjectWorkspaceForPrompt | null;
};

/**
 * Product-style memory framing (similar in spirit to major assistants): notes are facts about the
 * user for when the *ask* benefits—not a personalization lever, seed list, or default story premise.
 */
const MEMORY_BACKGROUND = `The following are saved background notes about the user. They are factual reference about the user, not a creative brief, theme list, or instruction to feature these details.

Use a note only when the user's message clearly benefits from that specific information in a practical or substantive way (for example, recommendations or advice tied to a preference they are asking about). Do not surface them in greetings, casual chat, filler, or generic replies just to feel tailored.

For open-ended creative generation—stories, poems, essays, scripts, scenarios, or similar—unless the user explicitly asks you to personalize the work or to use what you know about them: do not use these notes to choose the topic, setting, characters, plot, or central idea. Treat them as irrelevant to what to write about; invent content independently. If they clearly request personalization or tie the task to their preferences or life, you may draw on these notes as appropriate.`;

function formatMemoryBullets(rows: { content: string }[]): string[] {
  return rows
    .map((m) => m.content.trim())
    .filter((t) => t.length > 0)
    .map((t) => `- ${t}`);
}

function formatProjectWorkspaceBlock(ws: ProjectWorkspaceForPrompt): string | null {
  const name = ws.name.replace(/\s+/g, " ").trim();
  const desc = ws.description.replace(/\s+/g, " ").trim();
  const inst = ws.instructions?.replace(/\s+/g, " ").trim() ?? "";

  const parts: string[] = [];
  if (name) {
    parts.push(`This conversation is in a project workspace named "${name}".`);
  } else if (desc || inst) {
    parts.push("This conversation is in a project workspace.");
  }
  if (desc) {
    parts.push(`Project description:\n${desc}`);
  }
  if (inst) {
    parts.push(`Project instructions:\n${inst}`);
  }

  if (parts.length === 0) return null;
  return parts.join("\n\n");
}

/**
 * Builds one concatenated system prefix for Ollama. Conceptual order:
 * 1. Current date and time (always, evaluated per request)
 * 2. Server / global (`AppConfig.globalSystemPrompt`)
 * 3. User base (`User.systemPrompt`)
 * 4. Project workspace (name, description, optional instructions) when the chat belongs to a project
 * 5. Memory block (when `user.memoryEnabled` and notes exist)
 */
export async function buildStackedSystemText(
  user: User,
  options?: SystemStackOptions
): Promise<string> {
  const parts: string[] = [formatCurrentDateTimeForSystemPrompt(new Date(), user.timezone)];

  const app = await getOrCreateAppConfig();
  const globalPrompt = app.globalSystemPrompt?.trim();
  if (globalPrompt) parts.push(globalPrompt);

  const userPrompt = user.systemPrompt?.trim();
  if (userPrompt) parts.push(userPrompt);

  const prefAddendum = buildUserPreferenceAddendum(user);
  if (prefAddendum) parts.push(prefAddendum);

  const ws = options?.projectWorkspace;
  if (ws) {
    const projectBlock = formatProjectWorkspaceBlock(ws);
    if (projectBlock) parts.push(projectBlock);
  }

  if (user.memoryEnabled) {
    const memories = await prisma.memory.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: MEMORY_FETCH_LIMIT,
      select: { content: true },
    });
    if (memories.length > 0) {
      const chronological = [...memories].reverse();
      const bullets = formatMemoryBullets(chronological);
      if (bullets.length > 0) {
        parts.push(`${MEMORY_BACKGROUND}\n\n${bullets.join("\n")}`);
      }
    }
  }

  return parts.join("\n\n");
}

/** Project fields for prompts when the chat is in a project owned by the user. */
export async function getProjectWorkspaceForUserChat(
  chatId: string,
  userId: string
): Promise<ProjectWorkspaceForPrompt | null> {
  const chat = await prisma.chat.findFirst({
    where: { id: chatId, userId },
    select: { projectId: true },
  });
  if (!chat?.projectId) return null;
  const proj = await prisma.project.findFirst({
    where: { id: chat.projectId, userId },
    select: { name: true, description: true, systemPrompt: true },
  });
  if (!proj) return null;
  const instructions = proj.systemPrompt?.trim() ? proj.systemPrompt.trim() : null;
  return {
    name: proj.name ?? "",
    description: proj.description ?? "",
    instructions,
  };
}

/**
 * Same stacking as {@link buildStackedSystemText} for a chat row (loads user + optional project).
 * Returns empty string if the chat or user is missing.
 */
export async function buildStackedSystemTextForChatId(chatId: string): Promise<string> {
  const chat = await prisma.chat.findFirst({
    where: { id: chatId },
    select: { userId: true, projectId: true },
  });
  if (!chat) return "";
  const user = await prisma.user.findUnique({ where: { id: chat.userId } });
  if (!user) return "";

  let projectWorkspace: ProjectWorkspaceForPrompt | null = null;
  if (chat.projectId) {
    const proj = await prisma.project.findFirst({
      where: { id: chat.projectId, userId: chat.userId },
      select: { name: true, description: true, systemPrompt: true },
    });
    if (proj) {
      const instructions = proj.systemPrompt?.trim() ? proj.systemPrompt.trim() : null;
      projectWorkspace = {
        name: proj.name ?? "",
        description: proj.description ?? "",
        instructions,
      };
    }
  }

  return (await buildStackedSystemText(user, { projectWorkspace })).trim();
}

/**
 * Prepends a single leading `system` message built from {@link buildStackedSystemText}
 * (always includes current date/time for the request).
 */
export async function prependSystemMessages(
  user: User,
  historyMessages: OllamaChatMessage[],
  options?: SystemStackOptions
): Promise<OllamaChatMessage[]> {
  const combined = (await buildStackedSystemText(user, options)).trim();
  if (!combined) return historyMessages;

  const systemMsg: OllamaChatMessage = { role: "system", content: combined };
  return [systemMsg, ...historyMessages];
}
