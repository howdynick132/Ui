import { envOllamaBase } from "@/lib/ollama";

/** Encode path segments safely (already decoded from Next route). */
export function buildUpstreamUrlFromSegments(pathSegments: string[]): string {
  const base = envOllamaBase().replace(/\/$/, "");
  if (pathSegments.length === 0) return `${base}/`;
  return `${base}/${pathSegments.map((s) => encodeURIComponent(s)).join("/")}`;
}

export function filterProxyRequestHeaders(req: Request): Headers {
  const out = new Headers();
  req.headers.forEach((value, key) => {
    const lk = key.toLowerCase();
    if (lk === "host" || lk === "connection") return;
    out.set(key, value);
  });
  return out;
}

export type PreparedBody = { body: BodyInit | null; model: string | null };

export async function prepareForwardBody(req: Request): Promise<PreparedBody> {
  if (req.method === "GET" || req.method === "HEAD") return { body: null, model: null };
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) {
    return { body: req.body, model: null };
  }
  const cl = req.headers.get("content-length");
  const n = cl ? parseInt(cl, 10) : 0;
  if (n > 0 && n <= 65_536) {
    const buf = await req.arrayBuffer();
    let model: string | null = null;
    try {
      const j = JSON.parse(new TextDecoder().decode(buf)) as { model?: unknown };
      if (typeof j.model === "string" && j.model.trim()) model = j.model.trim();
    } catch {
      /* ignore */
    }
    return { body: buf, model };
  }
  return { body: req.body, model: null };
}

let forwardActive = 0;
const forwardWaiters: Array<() => void> = [];

/** Process-wide limit for concurrent upstream Ollama forwards (waiting is not "queued" status). */
export async function acquireDeveloperProxyForward(max: number | null | undefined): Promise<void> {
  if (max == null || max <= 0) return;
  if (forwardActive < max) {
    forwardActive++;
    return;
  }
  await new Promise<void>((resolve) => forwardWaiters.push(resolve));
  forwardActive++;
}

export function releaseDeveloperProxyForward(max: number | null | undefined): void {
  if (max == null || max <= 0) return;
  forwardActive--;
  const next = forwardWaiters.shift();
  if (next) next();
}

/** Best-effort before upstream response headers (matches route heuristics in isObservingNdjsonResponse). */
export function guessStreamObservationFromRoute(routePath: string): boolean {
  return (
    routePath.includes("/api/chat") ||
    routePath.includes("/api/generate") ||
    routePath.includes("/api/pull")
  );
}

export function isObservingNdjsonResponse(res: Response, routePath: string): boolean {
  const ct = (res.headers.get("content-type") ?? "").toLowerCase();
  if (ct.includes("ndjson") || ct.includes("text/event-stream")) return true;
  return guessStreamObservationFromRoute(routePath);
}
