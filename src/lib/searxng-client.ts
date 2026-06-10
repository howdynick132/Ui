/** Client for self-hosted SearXNG JSON API (same host, no secrets in requests). */

import * as http from "node:http";
import * as https from "node:https";

export type SearxngResult = {
  title: string;
  url: string;
  content: string;
};

export type SearxngSearchOutcome = {
  results: SearxngResult[];
  /** Distinct hosts in results (for UI "N sites"). */
  uniqueHosts: number;
  rawResultCount: number;
  error?: string;
};

/** Undici often throws TypeError "fetch failed" with the real reason on `.cause`. */
function describeFetchError(e: unknown): string {
  if (!(e instanceof Error)) return "Search failed";
  const bits: string[] = [];
  let cur: Error | undefined = e;
  for (let i = 0; i < 6 && cur; i++) {
    const code = (cur as NodeJS.ErrnoException).code;
    const msg = cur.message?.trim();
    if (code && code !== "ERR_INVALID_THIS") bits.push(String(code));
    if (msg && msg !== "fetch failed" && !bits.includes(msg)) bits.push(msg);
    const nextCause: unknown = cur.cause;
    cur = nextCause instanceof Error ? nextCause : undefined;
  }
  const joined = bits.filter(Boolean).join(" — ");
  return joined || e.message;
}

/**
 * SearXNG is often bound to 127.0.0.1 only. Node may resolve `localhost` to ::1 first, so
 * connections fail with a useless "fetch failed". Map loopback names to IPv4.
 */
export function normalizeSearxngBaseUrl(url: string): string {
  const trimmed = (url ?? "").trim().replace(/\/$/, "");
  if (!trimmed) return "";
  try {
    const u = new URL(trimmed);
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h === "::1") {
      u.hostname = "127.0.0.1";
    }
    let out = u.toString();
    if (out.endsWith("/")) out = out.slice(0, -1);
    return out;
  } catch {
    return trimmed;
  }
}

type NodeHttpResult = { statusCode: number; body: string };

function nodeHttpGet(urlString: string, timeoutMs: number): Promise<NodeHttpResult> {
  return new Promise((resolve, reject) => {
    const u = new URL(urlString);
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(
      urlString,
      {
        method: "GET",
        headers: {
          Accept: "application/json, text/plain;q=0.9,*/*;q=0.8",
          "User-Agent": "LocalChat/1.0 (SearXNG JSON client)",
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(chunk as Buffer));
        res.on("end", () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error(`Timeout after ${timeoutMs}ms`));
    });
    req.end();
  });
}

/** GET /healthz when available; else GET / with short timeout. */
export async function searxngHealth(baseUrl: string): Promise<{
  ok: boolean;
  latencyMs: number;
  error?: string;
}> {
  const base = normalizeSearxngBaseUrl(baseUrl);
  const t0 = Date.now();
  let lastErr = "Unreachable";
  for (const path of ["/healthz", "/"]) {
    try {
      const url = `${base}${path}`;
      const { statusCode } = await nodeHttpGet(url, 4000);
      const latencyMs = Date.now() - t0;
      if (statusCode >= 200 && statusCode < 300) return { ok: true, latencyMs };
      lastErr = `HTTP ${statusCode}`;
    } catch (e) {
      lastErr = describeFetchError(e);
    }
  }
  return { ok: false, latencyMs: Date.now() - t0, error: lastErr };
}

export type SearxngSearchParams = {
  baseUrl: string;
  query: string;
  language?: string;
  safesearch: number;
  limit: number;
};

export async function searxngSearch(params: SearxngSearchParams): Promise<SearxngSearchOutcome> {
  const base = normalizeSearxngBaseUrl(params.baseUrl);
  const q = new URLSearchParams({
    q: params.query,
    format: "json",
    safesearch: String(Math.min(2, Math.max(0, params.safesearch))),
  });
  if (params.language?.trim()) {
    q.set("language", params.language.trim());
  }

  try {
    const url = `${base}/search?${q.toString()}`;
    const { statusCode, body } = await nodeHttpGet(url, 25_000);
    if (statusCode < 200 || statusCode >= 300) {
      return {
        results: [],
        uniqueHosts: 0,
        rawResultCount: 0,
        error: `SearXNG HTTP ${statusCode}`,
      };
    }
    let data: { results?: { title?: string; url?: string; content?: string }[] };
    try {
      data = JSON.parse(body) as { results?: { title?: string; url?: string; content?: string }[] };
    } catch {
      return {
        results: [],
        uniqueHosts: 0,
        rawResultCount: 0,
        error: "SearXNG returned non-JSON (check format=json and server URL)",
      };
    }
    const raw = data.results ?? [];
    const results: SearxngResult[] = [];
    const hosts = new Set<string>();
    for (const r of raw) {
      if (!r.url) continue;
      const title = (r.title ?? "").trim() || r.url;
      const content = (r.content ?? "").trim();
      results.push({ title, url: r.url, content });
      try {
        hosts.add(new URL(r.url).hostname);
      } catch {
        /* ignore */
      }
      if (results.length >= params.limit) break;
    }
    return {
      results,
      uniqueHosts: hosts.size,
      rawResultCount: raw.length,
    };
  } catch (e) {
    return {
      results: [],
      uniqueHosts: 0,
      rawResultCount: 0,
      error: describeFetchError(e),
    };
  }
}

export function webSearchResultLimit(amount: string): number {
  switch (amount) {
    case "less":
    case "few":
      return 5;
    case "more":
    case "many":
      return 18;
    default:
      return 10;
  }
}

/** Map app region to SearXNG `language` param (simple). */
export function searxngLanguageFromConfig(
  mode: string,
  region: string | null | undefined
): string | undefined {
  if (mode === "manual" && region?.trim()) {
    const r = region.trim();
    if (r.includes("-")) return r.split("-")[0]!.toLowerCase();
    return r.toLowerCase();
  }
  return undefined;
}
