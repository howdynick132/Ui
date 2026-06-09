import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createSession, setSessionCookieHeader, verifyPassword } from "@/lib/auth";
import { loginIdentifierSchema, normalizeLoginIdentifier } from "@/lib/login-identifier";
import {
  checkLoginThrottle,
  clearLoginFailuresOnSuccess,
  getClientIpFromRequest,
  recordLoginFailure,
} from "@/lib/login-rate-limit";

const bodySchema = z.object({
  email: loginIdentifierSchema,
  password: z.string().min(1).max(128),
});

export async function POST(req: Request) {
  const count = await prisma.user.count();
  if (count === 0) {
    return NextResponse.json({ error: "Complete setup first" }, { status: 400 });
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const { email, password } = parsed.data;
  const accountKey = normalizeLoginIdentifier(email);
  const ip = getClientIpFromRequest(req);

  const throttle = await checkLoginThrottle(accountKey, ip);
  if (!throttle.allowed) {
    return NextResponse.json(
      {
        error: throttle.message,
        rateLimited: true,
        retryAfterSeconds: throttle.retryAfterSeconds,
        blockedUntil: throttle.blockedUntil.toISOString(),
        limitedBy: throttle.limitedBy,
      },
      {
        status: 429,
        headers: { "Retry-After": String(throttle.retryAfterSeconds) },
      }
    );
  }

  const user = await prisma.user.findUnique({
    where: { email: accountKey },
  });
  if (!user || !verifyPassword(password, user.passwordHash)) {
    await recordLoginFailure(accountKey, ip);
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  await clearLoginFailuresOnSuccess(accountKey, ip);

  const token = await createSession(user.id);
  const res = NextResponse.json({ ok: true });
  res.headers.append("Set-Cookie", setSessionCookieHeader(token));
  return res;
}
