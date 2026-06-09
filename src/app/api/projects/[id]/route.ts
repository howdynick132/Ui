import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";

const patchSchema = z.object({
  name: z.string().min(1).max(200).trim().optional(),
  description: z.string().max(2000).optional(),
  systemPrompt: z.string().max(100_000).optional(),
});

type Ctx = { params: Promise<{ id: string }> };

async function getOwnedProject(userId: string, projectId: string) {
  return prisma.project.findFirst({
    where: { id: projectId, userId },
  });
}

export async function GET(_req: Request, ctx: Ctx) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  const project = await getOwnedProject(user.id, id);
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const chatCount = await prisma.chat.count({
    where: { projectId: project.id, userId: user.id },
  });

  return NextResponse.json({
    project: {
      id: project.id,
      name: project.name,
      description: project.description,
      systemPrompt: project.systemPrompt,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      chatCount,
    },
  });
}

export async function PATCH(req: Request, ctx: Ctx) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  const project = await getOwnedProject(user.id, id);
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });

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

  const data: { name?: string; description?: string; systemPrompt?: string } = {};
  if (parsed.data.name !== undefined) data.name = parsed.data.name;
  if (parsed.data.description !== undefined) data.description = parsed.data.description.trim();
  if (parsed.data.systemPrompt !== undefined) data.systemPrompt = parsed.data.systemPrompt.trim();

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "No changes" }, { status: 400 });
  }

  const updated = await prisma.project.update({
    where: { id: project.id },
    data,
  });

  const chatCount = await prisma.chat.count({
    where: { projectId: updated.id, userId: user.id },
  });

  return NextResponse.json({
    project: {
      id: updated.id,
      name: updated.name,
      description: updated.description,
      systemPrompt: updated.systemPrompt,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
      chatCount,
    },
  });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  const project = await getOwnedProject(user.id, id);
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.project.delete({ where: { id: project.id } });
  return NextResponse.json({ ok: true });
}
