import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import prisma from "@/lib/prisma";

export async function POST() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  await prisma.developerOllamaProxyRequest.deleteMany({
    where: { endedAt: { not: null } },
  });
  return NextResponse.json({ ok: true });
}
