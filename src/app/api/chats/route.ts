import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { hasActiveStream } from "@/lib/stream-registry";

const createSchema = z.object({
  model: z.string().min(1).max(200).optional(),
  title: z.string().max(200).optional(),
  projectId: z.string().min(1).max(80).optional(),
});

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const projectIdParam = new URL(req.url).searchParams.get("projectId")?.trim() ?? "";

  if (projectIdParam) {
    const proj = await prisma.project.findFirst({
      where: { id: projectIdParam, userId: user.id },
      select: { id: true },
    });
    if (!proj) return NextResponse.json({ error: "Project not found" }, { status: 404 });

    const chats = await prisma.chat.findMany({
      where: { userId: user.id, projectId: projectIdParam },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        model: true,
        updatedAt: true,
        createdAt: true,
        projectId: true,
        project: { select: { id: true, name: true } },
      },
    });
    return NextResponse.json({
      chats: chats.map((c) => ({
        id: c.id,
        title: c.title,
        model: c.model,
        updatedAt: c.updatedAt,
        createdAt: c.createdAt,
        projectId: c.projectId,
        project: c.project,
        streamActive: hasActiveStream(c.id),
      })),
    });
  }

  const chats = await prisma.chat.findMany({
    where: { userId: user.id, projectId: null },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      model: true,
      updatedAt: true,
      createdAt: true,
      projectId: true,
    },
  });
  return NextResponse.json({
    chats: chats.map((c) => ({
      ...c,
      streamActive: hasActiveStream(c.id),
    })),
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let json: unknown = {};
  try {
    if (req.headers.get("content-length") !== "0") {
      json = await req.json();
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = createSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const envDefault = process.env.DEFAULT_OLLAMA_MODEL?.trim();
  const model =
    parsed.data.model?.trim() || user.defaultModel?.trim() || envDefault || "";
  const title = parsed.data.title?.trim() || (model ? model : "New chat");

  let projectId: string | null = null;
  let projectSummary: { id: string; name: string } | null = null;
  const rawPid = parsed.data.projectId?.trim();
  if (rawPid) {
    const proj = await prisma.project.findFirst({
      where: { id: rawPid, userId: user.id },
      select: { id: true, name: true },
    });
    if (!proj) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    projectId = proj.id;
    projectSummary = { id: proj.id, name: proj.name };
  }

  const chat = await prisma.chat.create({
    data: {
      userId: user.id,
      title,
      model,
      projectId,
    },
  });

  return NextResponse.json({
    chat: {
      id: chat.id,
      title: chat.title,
      model: chat.model,
      updatedAt: chat.updatedAt,
      createdAt: chat.createdAt,
      projectId: chat.projectId,
      project: projectSummary,
    },
  });
}

export async function DELETE() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const result = await prisma.chat.deleteMany({ where: { userId: user.id } });
  return NextResponse.json({ ok: true, deleted: result.count });
}
