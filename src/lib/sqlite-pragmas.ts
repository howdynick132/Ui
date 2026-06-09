import type { PrismaClient } from "@prisma/client";

let applied = false;

/**
 * Run once per process. WAL + busy_timeout greatly reduce SQLite lock timeouts when many
 * Next.js routes hit the DB concurrently (dev Turbopack, model picker polling, etc.).
 */
export async function applySqlitePragmasOnce(client: PrismaClient): Promise<void> {
  if (applied) return;
  const url = process.env.DATABASE_URL ?? "";
  if (!url.startsWith("file:")) return;

  try {
    await client.$connect();
    // SQLite returns rows for these PRAGMAs; $executeRaw rejects that ("Execute returned results").
    await client.$queryRawUnsafe(`PRAGMA journal_mode = WAL;`);
    await client.$queryRawUnsafe(`PRAGMA busy_timeout = 60000;`);
    await client.$queryRawUnsafe(`PRAGMA synchronous = NORMAL;`);
    applied = true;
  } catch {
    /* ignore — non-SQLite or read-only */
  }
}
