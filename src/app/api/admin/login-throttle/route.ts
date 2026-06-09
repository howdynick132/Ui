import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import {
  deleteLoginFailuresForAccount,
  deleteLoginFailuresForIps,
  getAdminLoginThrottleDetail,
} from "@/lib/login-rate-limit";
import prisma from "@/lib/prisma";

const postSchema = z.object({
  userId: z.string().min(1),
  scope: z.enum(["account", "ips"]),
  ips: z.array(z.string().min(1).max(128)).optional(),
});

export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const userId = new URL(req.url).searchParams.get("userId")?.trim();
  if (!userId) {
    return NextResponse.json({ error: "Missing userId" }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const detail = await getAdminLoginThrottleDetail(user.email);
  return NextResponse.json(detail);
}

export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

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

  const { userId, scope, ips } = parsed.data;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  if (scope === "account") {
    await deleteLoginFailuresForAccount(user.email);
  } else {
    if (!ips?.length) {
      return NextResponse.json({ error: "Select at least one IP" }, { status: 400 });
    }
    await deleteLoginFailuresForIps(ips);
  }

  const detail = await getAdminLoginThrottleDetail(user.email);
  return NextResponse.json({ ok: true, detail });
}
