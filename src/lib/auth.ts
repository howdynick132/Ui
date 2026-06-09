import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { cookies } from "next/headers";
import prisma from "./prisma";

export const SESSION_COOKIE = "ui_session";
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30; // 30 days

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 12);
}

export function verifyPassword(plain: string, hash: string): boolean {
  return bcrypt.compareSync(plain, hash);
}

export function newSessionToken(): string {
  return randomBytes(32).toString("hex");
}

function cookieFlags(): string {
  const secure = process.env.NODE_ENV === "production";
  const parts = [
    `Path=/`,
    `HttpOnly`,
    `SameSite=Lax`,
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function setSessionCookieHeader(token: string): string {
  return `${SESSION_COOKIE}=${token}; ${cookieFlags()}`;
}

export function clearSessionCookieHeader(): string {
  const secure = process.env.NODE_ENV === "production";
  const parts = [`Path=/`, `HttpOnly`, `SameSite=Lax`, `Max-Age=0`];
  if (secure) parts.push("Secure");
  return `${SESSION_COOKIE}=; ${parts.join("; ")}`;
}

function isSqliteLockTimeout(e: unknown): boolean {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError &&
    (e.code === "P1008" || e.code === "P2034")
  );
}

export async function getSessionUser() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const session = await prisma.session.findUnique({
        where: { token },
        include: { user: true },
      });
      if (!session || session.expiresAt < new Date()) {
        return null;
      }
      return session.user;
    } catch (e) {
      if (attempt === 0 && isSqliteLockTimeout(e)) {
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }
      throw e;
    }
  }
  return null;
}

export async function createSession(userId: string) {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SEC * 1000);
  await prisma.session.create({
    data: { userId, token, expiresAt },
  });
  return token;
}

export async function destroySessionByToken(token: string | undefined) {
  if (!token) return;
  await prisma.session.deleteMany({ where: { token } });
}

export async function logoutFromCookies() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  await destroySessionByToken(token);
}
