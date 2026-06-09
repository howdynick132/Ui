import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { serializeChatForClient } from "@/lib/chat-with-project";

const patchSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  /** Empty string clears the chat model (e.g. after Ollama delete); user must pick again before send. */
  model: z.string().max(200).optional(),
});

type Ctx = { params: Promise<{ id: string }> };

async function getOwnedChat(userId: string, chatId: string) {
  return prisma.chat.findFirst({
    where: { id: chatId, userId },
  });
}

export async function GET(_req: Request, ctx: Ctx) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  const chat = await getOwnedChat(user.id, id);
  if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const payload = await serializeChatForClient(chat, user.id);
  return NextResponse.json({ chat: payload });
}

export async function PATCH(req: Request, ctx: Ctx) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  const chat = await getOwnedChat(user.id, id);
  if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const data: { title?: string; model?: string } = {};
  if (parsed.data.title !== undefined) data.title = parsed.data.title.trim();
  if (parsed.data.model !== undefined) data.model = parsed.data.model.trim();

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "No changes" }, { status: 400 });
  }

  const updated = await prisma.chat.update({
    where: { id: chat.id },
    data,
  });

  const payload = await serializeChatForClient(updated, user.id);
  return NextResponse.json({ chat: payload });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  const chat = await getOwnedChat(user.id, id);
  if (!chat) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.chat.delete({ where: { id: chat.id } });
  return NextResponse.json({ ok: true });
}
