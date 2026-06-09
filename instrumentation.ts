export async function register() {
  if (process.env.NEXT_RUNTIME === "edge") return;

  const { default: prisma } = await import("./src/lib/prisma");
  const { applySqlitePragmasOnce } = await import("./src/lib/sqlite-pragmas");
  await applySqlitePragmasOnce(prisma);

  const { startAutoRebootWorker } = await import("./src/lib/auto-reboot-worker");
  startAutoRebootWorker();

  /** Defer: full-table scan + updates can lock SQLite for a long time; let the server serve traffic first. */
  const { cleanupStaleStreamMessagesOnBoot } = await import("./src/lib/stream-boot-cleanup");
  setTimeout(() => {
    void cleanupStaleStreamMessagesOnBoot();
  }, 0);
}
