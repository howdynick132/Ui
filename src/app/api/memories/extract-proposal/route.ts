import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { extractMemoryCandidate, saveMemoryForUser } from "@/lib/memory-proposal";
import prisma from "@/lib/prisma";

const bodySchema = z.object({
  chatId: z.string().min(1),
  assistantMessageId: z.string().min(1),
  model: z.string().min(1).optional(),
});

function modelFromResponseMeta(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const meta = JSON.parse(raw) as { model?: unknown };
    return typeof meta.model === "string" && meta.model.trim() ? meta.model.trim() : null;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const { chatId, assistantMessageId } = parsed.data;

  const assistant = await prisma.message.findFirst({
    where: {
      id: assistantMessageId,
      chatId,
      role: "assistant",
      chat: { userId: user.id },
    },
    select: { content: true, createdAt: true, responseMeta: true },
  });
  if (!assistant) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const userMessage = await prisma.message.findFirst({
    where: {
      chatId,
      role: "user",
      createdAt: { lte: assistant.createdAt },
    },
    orderBy: { createdAt: "desc" },
    select: { content: true },
  });

  const userText = userMessage?.content?.trim() ?? "";
  const assistantText = assistant.content?.trim() ?? "";
  if (!userText || !assistantText) {
    return NextResponse.json({ candidate: null, saved: false });
  }

  const model =
    parsed.data.model?.trim() ||
    modelFromResponseMeta(assistant.responseMeta) ||
    (await prisma.chat.findFirst({ where: { id: chatId }, select: { model: true } }))?.model?.trim() ||
    "";

  if (!model) {
    return NextResponse.json({ error: "Model not available" }, { status: 400 });
  }

  const candidate = await extractMemoryCandidate({
    user,
    userMessage: userText,
    assistantMessage: assistantText,
    model,
  });

  if (!candidate) {
    return NextResponse.json({ candidate: null, saved: false });
  }

  if (user.memoryAskBeforeSave) {
    return NextResponse.json({ candidate, saved: false });
  }

  await saveMemoryForUser(user.id, candidate);
  return NextResponse.json({ candidate, saved: true });
}
