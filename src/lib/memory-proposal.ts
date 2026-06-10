import type { User } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  effectiveOllamaBase,
  envMemoryExtractionModelName,
  ollamaChatOnce,
  ollamaKeepAliveFromAppConfigMinutes,
} from "@/lib/ollama";
import { getOrCreateAppConfig } from "@/lib/app-config";

const EXTRACTION_PROMPT = `Extract one durable fact about the user from this chat turn (name, age, preference, project, etc.).
Skip greetings, small talk, and one-off questions.
If nothing qualifies, reply exactly: NONE
Otherwise one short sentence, no quotes or prefix.`;

export async function extractMemoryCandidate(opts: {
  user: User;
  userMessage: string;
  assistantMessage: string;
  model: string;
}): Promise<string | null> {
  if (!opts.user.memoryEnabled || !opts.user.memoryAutoSave) return null;
  const userText = opts.userMessage.trim();
  const assistantText = opts.assistantMessage.trim();
  if (userText.length < 8 || assistantText.length < 20) return null;

  const appCfg = await getOrCreateAppConfig();
  const baseUrl = effectiveOllamaBase(opts.user);
  const keepAlive = ollamaKeepAliveFromAppConfigMinutes(appCfg.ollamaModelKeepAliveMinutes);
  const extractionModel = envMemoryExtractionModelName(opts.model);

  try {
    const res = await ollamaChatOnce(
      baseUrl,
      extractionModel,
      [
        { role: "system", content: EXTRACTION_PROMPT },
        {
          role: "user",
          content: `User:\n${userText.slice(0, 700)}\n\nAssistant:\n${assistantText.slice(0, 700)}`,
        },
      ],
      { keepAlive, numPredict: 48, ollamaOptions: { temperature: 0.1 } }
    );

    const raw = res.content?.trim() ?? "";
    if (!raw || /^NONE$/i.test(raw)) return null;
    if (raw.length < 8 || raw.length > 500) return null;
    return raw;
  } catch {
    return null;
  }
}

export async function saveMemoryForUser(userId: string, content: string): Promise<void> {
  const trimmed = content.trim();
  if (!trimmed) return;
  const dup = await prisma.memory.findFirst({
    where: { userId, content: trimmed },
    select: { id: true },
  });
  if (dup) return;
  await prisma.memory.create({ data: { userId, content: trimmed } });
}

export async function userHadMemoriesInjected(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { memoryEnabled: true },
  });
  if (!user?.memoryEnabled) return false;
  const count = await prisma.memory.count({ where: { userId } });
  return count > 0;
}
