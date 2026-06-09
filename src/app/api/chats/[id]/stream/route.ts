import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  cancelStream,
  createRegistrySseResponse,
  hasActiveStream,
} from "@/lib/stream-registry";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  const user = await getSessionUser();
  if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });

  const { id: chatId } = await ctx.params;
  const chat = await prisma.chat.findFirst({
    where: { id: chatId, userId: user.id },
  });
  if (!chat) return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });

  if (!hasActiveStream(chatId)) {
    return Response.json({ active: false });
  }

  return createRegistrySseResponse(chatId, req.signal);
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const user = await getSessionUser();
  if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });

  const { id: chatId } = await ctx.params;
  const chat = await prisma.chat.findFirst({
    where: { id: chatId, userId: user.id },
  });
  if (!chat) return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });

  const ok = cancelStream(chatId);
  return Response.json({ ok: true, cancelled: ok });
}
