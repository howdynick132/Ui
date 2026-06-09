import fs from "node:fs";
import type { AppConfig } from "@prisma/client";
import { normalizeSearxngBaseUrl, searxngHealth } from "@/lib/searxng-client";

/**
 * Process env wins so Docker / k8s can point at the real SearXNG without DB edits.
 * See README “Web search (SearXNG)”.
 */
export function getConfiguredSearxngBaseRaw(cfg: AppConfig): string {
  const env = process.env.SEARXNG_BASE_URL?.trim();
  if (env) return env;
  const db = (cfg.searxngBaseUrl ?? "").trim();
  if (db) return db;
  return "http://127.0.0.1:8000";
}

export function isProbablyDocker(): boolean {
  try {
    return fs.existsSync("/.dockerenv");
  } catch {
    return false;
  }
}

/**
 * When the Next server runs in Docker and SearXNG listens on the host’s loopback,
 * 127.0.0.1 inside the container is wrong — use host.docker.internal.
 */
export function loopbackDockerHostAlternate(rawBase: string): string | null {
  if (!isProbablyDocker()) return null;
  try {
    const u = new URL(rawBase.trim());
    const h = u.hostname.toLowerCase();
    if (h !== "127.0.0.1" && h !== "localhost" && h !== "::1") return null;
    u.hostname = "host.docker.internal";
    return normalizeSearxngBaseUrl(u.toString());
  } catch {
    return null;
  }
}

type ResolveCache = { key: string; url: string; expires: number };
let resolveCache: ResolveCache | null = null;
const CACHE_TTL_MS = 25_000;

/**
 * Picks a SearXNG base URL that responds to /healthz (or /). Caches successes briefly.
 */
export async function resolveReachableSearxngBaseUrl(cfg: AppConfig): Promise<string> {
  const raw = getConfiguredSearxngBaseRaw(cfg);
  const cacheKey = raw;
  const now = Date.now();
  if (resolveCache && resolveCache.key === cacheKey && resolveCache.expires > now) {
    return resolveCache.url;
  }

  const primary = normalizeSearxngBaseUrl(raw) || "http://127.0.0.1:8000";
  const h1 = await searxngHealth(primary);
  if (h1.ok) {
    resolveCache = { key: cacheKey, url: primary, expires: now + CACHE_TTL_MS };
    return primary;
  }

  const alt = loopbackDockerHostAlternate(raw);
  if (alt && alt !== primary) {
    const h2 = await searxngHealth(alt);
    if (h2.ok) {
      resolveCache = { key: cacheKey, url: alt, expires: now + CACHE_TTL_MS };
      return alt;
    }
  }

  return primary;
}
