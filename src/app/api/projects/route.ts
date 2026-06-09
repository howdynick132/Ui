import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";

const createSchema = z.object({
  name: z.string().min(1).max(200).trim(),
  description: z.string().min(1).max(2000).trim(),
  systemPrompt: z.string().max(100_000).optional(),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const projects = await prisma.project.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      name: true,
      description: true,
      systemPrompt: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { chats: true } },
    },
  });

  const chatActivity = await prisma.chat.groupBy({
    by: ["projectId"],
    where: { userId: user.id, projectId: { not: null } },
    _max: { updatedAt: true },
  });
  const lastChatActivity = new Map<string, Date>();
  for (const row of chatActivity) {
    if (row.projectId && row._max.updatedAt) {
      lastChatActivity.set(row.projectId, row._max.updatedAt);
    }
  }

  return NextResponse.json({
    projects: projects.map((p) => {
      const chatLatest = lastChatActivity.get(p.id);
      const lastActivityAt = chatLatest ?? p.updatedAt;
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        systemPrompt: p.systemPrompt,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        lastActivityAt,
        chatCount: p._count.chats,
      };
    }),
  });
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

  const parsed = createSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const systemPrompt = parsed.data.systemPrompt?.trim() ?? "";

  const project = await prisma.project.create({
    data: {
      userId: user.id,
      name: parsed.data.name,
      description: parsed.data.description,
      systemPrompt,
    },
  });

  return NextResponse.json({
    project: {
      id: project.id,
      name: project.name,
      description: project.description,
      systemPrompt: project.systemPrompt,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      chatCount: 0,
    },
  });
}
