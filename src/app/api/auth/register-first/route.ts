import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createSession, hashPassword, setSessionCookieHeader } from "@/lib/auth";
import { loginIdentifierSchema, normalizeLoginIdentifier } from "@/lib/login-identifier";

const bodySchema = z.object({
  email: loginIdentifierSchema,
  password: z.string().min(8).max(128),
  displayName: z.string().max(100).optional(),
});

/** One possible row id — uniqueness guarantees only one setup claim exists. */
const INITIAL_SETUP_LOCK_ID = "singleton";

function isUniqueConstraintError(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  }

  const { email, password, displayName } = parsed.data;
  const normalized = normalizeLoginIdentifier(email);

  if ((await prisma.user.count()) > 0) {
    return NextResponse.json({ error: "Setup already completed" }, { status: 403 });
  }

  try {
    const user = await prisma.$transaction(async (tx) => {
      // Remove setup lock only while there are zero users (safe under concurrency with the insert below).
      await tx.$executeRaw`DELETE FROM "InitialSetupLock" WHERE NOT EXISTS (SELECT 1 FROM "User" LIMIT 1)`;
      await tx.initialSetupLock.create({ data: { id: INITIAL_SETUP_LOCK_ID } });
      const n = await tx.user.count();
      if (n > 0) {
        const err = new Error("Setup already completed");
        (err as { code?: string }).code = "SETUP_DONE";
        throw err;
      }
      return tx.user.create({
        data: {
          email: normalized,
          passwordHash: hashPassword(password),
          displayName: displayName?.trim() || null,
          isAdmin: true,
        },
      });
    });

    const token = await createSession(user.id);
    const res = NextResponse.json({ ok: true, userId: user.id });
    res.headers.append("Set-Cookie", setSessionCookieHeader(token));
    return res;
  } catch (e) {
    if (isUniqueConstraintError(e)) {
      return NextResponse.json({ error: "Setup already completed" }, { status: 403 });
    }
    if (e instanceof Error && (e as { code?: string }).code === "SETUP_DONE") {
      return NextResponse.json({ error: "Setup already completed" }, { status: 403 });
    }
    throw e;
  }
}
