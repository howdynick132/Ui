import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import prisma from "@/lib/prisma";

const postSchema = z.object({
  content: z.string().min(1).max(10_000),
});

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim().toLowerCase() ?? "";

  const rows = await prisma.memory.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    select: { id: true, content: true, createdAt: true },
  });

  const filtered = q
    ? rows.filter((r) => r.content.toLowerCase().includes(q))
    : rows;

  return NextResponse.json({ memories: filtered });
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

  const parsed = postSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const m = await prisma.memory.create({
    data: { userId: user.id, content: parsed.data.content.trim() },
    select: { id: true, content: true, createdAt: true },
  });

  return NextResponse.json({ memory: m });
}

/** Clear all memories for the current user. */
export async function DELETE() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await prisma.memory.deleteMany({ where: { userId: user.id } });
  return NextResponse.json({ ok: true });
}
