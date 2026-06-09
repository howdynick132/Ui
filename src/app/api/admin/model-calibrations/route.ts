import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import prisma from "@/lib/prisma";

export async function DELETE() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const result = await prisma.modelContextCalibration.deleteMany({});
  return NextResponse.json({ ok: true, deleted: result.count });
}
