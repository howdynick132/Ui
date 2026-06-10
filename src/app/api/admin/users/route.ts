import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { hashPassword } from "@/lib/auth";
import { loginIdentifierSchema, normalizeLoginIdentifier } from "@/lib/login-identifier";
import { getAccountLoginThrottleBadge } from "@/lib/login-rate-limit";
import { avatarPublicUrl } from "@/lib/avatar-storage";
import prisma from "@/lib/prisma";

const postSchema = z.object({
  email: loginIdentifierSchema,
  password: z.string().min(8).max(128),
  displayName: z.string().max(100).optional(),
});

const patchSchema = z.object({
  userId: z.string().min(1),
  isAdmin: z.boolean().optional(),
  displayName: z.string().max(100).nullable().optional(),
  email: loginIdentifierSchema.optional(),
});

async function listUsersWithThrottleFlags() {
  const users = await prisma.user.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      email: true,
      displayName: true,
      profilePicturePath: true,
      isAdmin: true,
      createdAt: true,
    },
  });
  const badges = await Promise.all(users.map((u) => getAccountLoginThrottleBadge(u.email)));
  return users.map((u, i) => ({
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    profilePictureUrl: u.profilePicturePath
      ? `${avatarPublicUrl(u.id)}?v=${encodeURIComponent(u.profilePicturePath)}`
      : null,
    isAdmin: u.isAdmin,
    createdAt: u.createdAt.toISOString(),
    loginBlocked: badges[i]?.loginBlocked ?? false,
    loginBlockedUntil: badges[i]?.loginBlockedUntil ?? null,
  }));
}

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const users = await listUsersWithThrottleFlags();
  return NextResponse.json({ users, selfId: auth.user.id });
}

export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const count = await prisma.user.count();
  if (count === 0) {
    return NextResponse.json(
      { error: "Use initial setup to create the first user." },
      { status: 400 }
    );
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = postSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  }

  const { email, password, displayName } = parsed.data;
  const normalized = normalizeLoginIdentifier(email);

  const existing = await prisma.user.findUnique({ where: { email: normalized } });
  if (existing) {
    return NextResponse.json({ error: "This user is already registered" }, { status: 409 });
  }

  await prisma.user.create({
    data: {
      email: normalized,
      passwordHash: hashPassword(password),
      displayName: displayName?.trim() || null,
      isAdmin: false,
    },
  });

  const users = await listUsersWithThrottleFlags();
  return NextResponse.json({ users, selfId: auth.user.id });
}

export async function DELETE(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const userId = new URL(req.url).searchParams.get("userId")?.trim();
  if (!userId) {
    return NextResponse.json({ error: "Missing userId" }, { status: 400 });
  }

  if (userId === auth.user.id) {
    return NextResponse.json(
      { error: "You cannot delete your own account while signed in." },
      { status: 400 }
    );
  }

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

  if (target.isAdmin) {
    const adminCount = await prisma.user.count({ where: { isAdmin: true } });
    if (adminCount <= 1) {
      return NextResponse.json({ error: "Cannot delete the last admin account." }, { status: 400 });
    }
  }

  await prisma.loginFailure.deleteMany({ where: { accountKey: target.email } });
  await prisma.user.delete({ where: { id: userId } });

  const users = await listUsersWithThrottleFlags();
  return NextResponse.json({ users, selfId: auth.user.id });
}

export async function PATCH(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  }

  const { userId, isAdmin, displayName, email } = parsed.data;

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

  if (isAdmin === false && target.isAdmin) {
    const adminCount = await prisma.user.count({ where: { isAdmin: true } });
    if (adminCount <= 1) {
      return NextResponse.json(
        { error: "Cannot remove the last admin account." },
        { status: 400 }
      );
    }
  }

  if (email !== undefined) {
    const normalized = normalizeLoginIdentifier(email);
    const clash = await prisma.user.findFirst({
      where: { email: normalized, NOT: { id: userId } },
    });
    if (clash) {
      return NextResponse.json({ error: "That user name is already taken" }, { status: 409 });
    }
    if (normalized !== target.email) {
      await prisma.loginFailure.deleteMany({ where: { accountKey: target.email } });
    }
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      ...(isAdmin !== undefined ? { isAdmin } : {}),
      ...(displayName !== undefined
        ? { displayName: displayName === null ? null : displayName.trim() || null }
        : {}),
      ...(email !== undefined ? { email: normalizeLoginIdentifier(email) } : {}),
    },
  });

  const users = await listUsersWithThrottleFlags();
  return NextResponse.json({ users, selfId: auth.user.id });
}
