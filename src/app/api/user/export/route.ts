import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { serializeUserSettings } from "@/lib/user-settings-serialize";
import { USER_SETTINGS_SELECT } from "@/lib/user-settings-types";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [profile, chats, memories] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: USER_SETTINGS_SELECT }),
    prisma.chat.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      include: {
        messages: { orderBy: { createdAt: "asc" } },
        project: { select: { id: true, name: true } },
      },
    }),
    prisma.memory.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  if (!profile) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const settings = await serializeUserSettings(profile);
  const payload = {
    exportedAt: new Date().toISOString(),
    settings,
    chats: chats.map((c) => ({
      id: c.id,
      title: c.title,
      model: c.model,
      project: c.project,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      messages: c.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        thinking: m.thinking,
        createdAt: m.createdAt.toISOString(),
      })),
    })),
    memories: memories.map((m) => ({
      id: m.id,
      content: m.content,
      createdAt: m.createdAt.toISOString(),
    })),
  };

  const body = JSON.stringify(payload, null, 2);
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="local-chat-export-${user.id}.json"`,
    },
  });
}
