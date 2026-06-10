import type { AppConfig } from "@prisma/client";
import prisma from "@/lib/prisma";

const CACHE_TTL_MS = 10_000;
let cache: { row: AppConfig; at: number } | null = null;

/** Call after any `appConfig` row mutation so the next read sees fresh data. */
export function invalidateAppConfigCache(): void {
  cache = null;
  void import("@/lib/ollama-inference-concurrency").then(({ invalidateOllamaInferenceLimitCache }) => {
    invalidateOllamaInferenceLimitCache();
  });
}

export async function getOrCreateAppConfig(): Promise<AppConfig> {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_TTL_MS) return cache.row;

  const row = await prisma.appConfig.findUnique({ where: { id: "default" } });
  let next = row ?? (await prisma.appConfig.create({ data: { id: "default" } }));
  if (!next.developerOllamaProxyLanOnly) {
    next = await prisma.appConfig.update({
      where: { id: "default" },
      data: { developerOllamaProxyLanOnly: true },
    });
  }
  cache = { row: next, at: now };
  return next;
}
