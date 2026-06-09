import prisma from "@/lib/prisma";

/** Rolling window for counting failures (ms). */
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;

export function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/**
 * Cooldown after the last failure before another attempt is allowed,
 * based on how many failures are already in the window (including that last one).
 */
export function cooldownMsForFailureCount(c: number, seedForLongTier: string): number {
  if (c < 5) return 0;
  if (c <= 6) return 15_000;
  if (c <= 8) return 30_000;
  if (c <= 10) return 60_000;
  if (c <= 12) return 120_000;
  if (c <= 14) return 240_000;
  const span = 15 * 60 * 1000;
  return 15 * 60 * 1000 + (hashString(seedForLongTier) % span);
}

export function getClientIpFromRequest(req: Request): string {
  const xf = req.headers.get("x-forwarded-for");
  if (xf) {
    const first = xf.split(",")[0]?.trim();
    if (first) return first.slice(0, 128);
  }
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 128);
  return "unknown";
}

async function pruneOldFailures(): Promise<void> {
  const cutoff = new Date(Date.now() - LOGIN_FAILURE_WINDOW_MS);
  await prisma.loginFailure.deleteMany({ where: { createdAt: { lt: cutoff } } });
}

async function failureStats(accountKey: string, ip: string) {
  const since = new Date(Date.now() - LOGIN_FAILURE_WINDOW_MS);
  const [accountRows, ipRows] = await Promise.all([
    prisma.loginFailure.findMany({
      where: { accountKey, createdAt: { gte: since } },
      select: { createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.loginFailure.findMany({
      where: { ip, createdAt: { gte: since } },
      select: { createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const countA = accountRows.length;
  const countI = ipRows.length;
  const lastA = countA ? accountRows[countA - 1]!.createdAt : null;
  const lastI = countI ? ipRows[countI - 1]!.createdAt : null;
  return { countA, countI, lastA, lastI };
}

function unlockMs(
  count: number,
  last: Date | null,
  seedForLongTier: string
): number {
  if (count < 5 || !last) return 0;
  return last.getTime() + cooldownMsForFailureCount(count, seedForLongTier);
}

export type LoginThrottleDenied = {
  allowed: false;
  retryAfterSeconds: number;
  blockedUntil: Date;
  limitedBy: "account" | "ip" | "both";
  message: string;
};

export type LoginThrottleOk = { allowed: true };

export async function checkLoginThrottle(
  accountKey: string,
  ip: string
): Promise<LoginThrottleOk | LoginThrottleDenied> {
  await pruneOldFailures();
  const { countA, countI, lastA, lastI } = await failureStats(accountKey, ip);
  const unlockA = unlockMs(countA, lastA, `${accountKey}|account`);
  const unlockI = unlockMs(countI, lastI, `${ip}|ip`);
  const now = Date.now();
  const unlockAt = Math.max(unlockA, unlockI);
  if (now >= unlockAt) {
    return { allowed: true };
  }
  const blockedUntil = new Date(unlockAt);
  const retryAfterSeconds = Math.max(1, Math.ceil((unlockAt - now) / 1000));
  const accountContrib = unlockA > now;
  const ipContrib = unlockI > now;
  const limitedBy: "account" | "ip" | "both" =
    accountContrib && ipContrib ? "both" : accountContrib ? "account" : "ip";

  const untilStr = blockedUntil.toLocaleString(undefined, {
    dateStyle: "short",
    timeStyle: "medium",
  });
  const message = `Too many failed sign-in attempts. Try again in ${retryAfterSeconds} seconds. You can sign in again after ${untilStr}.`;
  return {
    allowed: false,
    retryAfterSeconds,
    blockedUntil,
    limitedBy,
    message,
  };
}

export async function recordLoginFailure(accountKey: string, ip: string): Promise<void> {
  await pruneOldFailures();
  await prisma.loginFailure.create({
    data: { accountKey, ip },
  });
}

export async function clearLoginFailuresOnSuccess(accountKey: string, ip: string): Promise<void> {
  await prisma.loginFailure.deleteMany({
    where: { OR: [{ accountKey }, { ip }] },
  });
}

type AccountThrottleSnapshot = {
  countA: number;
  lastA: Date | null;
  unlockA: number;
  blocked: boolean;
};

async function getAccountLoginThrottleSnapshot(accountKey: string): Promise<AccountThrottleSnapshot> {
  await pruneOldFailures();
  const since = new Date(Date.now() - LOGIN_FAILURE_WINDOW_MS);
  const accountRows = await prisma.loginFailure.findMany({
    where: { accountKey, createdAt: { gte: since } },
    select: { createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const countA = accountRows.length;
  const lastA = countA ? accountRows[countA - 1]!.createdAt : null;
  const unlockA = unlockMs(countA, lastA, `${accountKey}|account`);
  const blocked = Date.now() < unlockA;
  return { countA, lastA, unlockA, blocked };
}

/** Account-side only: used for admin list badge (next login delay for this identifier). */
export async function isAccountLoginBlocked(accountKey: string): Promise<boolean> {
  const s = await getAccountLoginThrottleSnapshot(accountKey);
  return s.blocked;
}

/** For admin UI: whether the account badge should show, and when account cooldown ends (ISO). */
export async function getAccountLoginThrottleBadge(accountKey: string): Promise<{
  loginBlocked: boolean;
  loginBlockedUntil: string | null;
}> {
  const s = await getAccountLoginThrottleSnapshot(accountKey);
  const loginBlockedUntil =
    s.blocked && s.countA >= 5 && s.lastA ? new Date(s.unlockA).toISOString() : null;
  return { loginBlocked: s.blocked, loginBlockedUntil };
}

export type AdminLoginThrottleDetail = {
  accountKey: string;
  accountFailureCount: number;
  accountUnlockAt: string | null;
  accountBlocked: boolean;
  ips: Array<{
    ip: string;
    failureCount: number;
    unlockAt: string | null;
    blocked: boolean;
  }>;
};

export async function getAdminLoginThrottleDetail(accountKey: string): Promise<AdminLoginThrottleDetail> {
  await pruneOldFailures();
  const since = new Date(Date.now() - LOGIN_FAILURE_WINDOW_MS);

  const accountRows = await prisma.loginFailure.findMany({
    where: { accountKey, createdAt: { gte: since } },
    select: { createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const countA = accountRows.length;
  const lastA = countA ? accountRows[countA - 1]!.createdAt : null;
  const unlockA = unlockMs(countA, lastA, `${accountKey}|account`);
  const accountBlocked = Date.now() < unlockA;

  const ipGroups = await prisma.loginFailure.groupBy({
    by: ["ip"],
    where: { accountKey, createdAt: { gte: since } },
  });

  const ips: AdminLoginThrottleDetail["ips"] = [];
  for (const { ip } of ipGroups) {
    const ipRows = await prisma.loginFailure.findMany({
      where: { ip, createdAt: { gte: since } },
      select: { createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    const countI = ipRows.length;
    const lastI = countI ? ipRows[countI - 1]!.createdAt : null;
    const unlockI = unlockMs(countI, lastI, `${ip}|ip`);
    const blocked = Date.now() < unlockI;
    ips.push({
      ip,
      failureCount: countI,
      unlockAt: countI >= 5 && lastI ? new Date(unlockI).toISOString() : null,
      blocked,
    });
  }

  return {
    accountKey,
    accountFailureCount: countA,
    accountUnlockAt: countA >= 5 && lastA ? new Date(unlockA).toISOString() : null,
    accountBlocked,
    ips,
  };
}

export async function deleteLoginFailuresForAccount(accountKey: string): Promise<number> {
  const r = await prisma.loginFailure.deleteMany({ where: { accountKey } });
  return r.count;
}

export async function deleteLoginFailuresForIps(ips: string[]): Promise<number> {
  if (ips.length === 0) return 0;
  const r = await prisma.loginFailure.deleteMany({ where: { ip: { in: ips } } });
  return r.count;
}
