import { NextResponse } from "next/server";
import type { User } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import prisma from "@/lib/prisma";

export type AdminAuthResult =
  | { ok: true; user: User }
  | { ok: false; response: NextResponse };

export async function requireAdmin(): Promise<AdminAuthResult> {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const user = await prisma.user.findUnique({ where: { id: sessionUser.id } });
  if (!user || !user.isAdmin) {
    return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { ok: true, user };
}
