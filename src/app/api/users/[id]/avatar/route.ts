import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { avatarContentType, avatarFileAbs } from "@/lib/avatar-storage";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const target = await prisma.user.findUnique({
    where: { id },
    select: { profilePicturePath: true, isAdmin: true },
  });
  if (!target?.profilePicturePath) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (session.id !== id && !session.isAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const buf = await readFile(avatarFileAbs(target.profilePicturePath));
    return new NextResponse(buf, {
      headers: {
        "Content-Type": avatarContentType(target.profilePicturePath),
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
