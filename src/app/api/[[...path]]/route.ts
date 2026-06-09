import { NextResponse } from "next/server";
import { getOrCreateAppConfig } from "@/lib/app-config";
import {
  createProxyRequestId,
  finishProxyRequest,
  registerProxyEntry,
  registerUpstreamAbort,
  takeAdminProxyCancelled,
  updateProxyEntry,
  wrapNdjsonObservingStream,
  type DeveloperProxyEntry,
} from "@/lib/developer-ollama-proxy-registry";
import {
  acquireDeveloperProxyForward,
  buildUpstreamUrlFromSegments,
  filterProxyRequestHeaders,
  guessStreamObservationFromRoute,
  isObservingNdjsonResponse,
  prepareForwardBody,
  releaseDeveloperProxyForward,
} from "@/lib/developer-ollama-proxy-forward";
import { isDeveloperOllamaGatewayLanClient } from "@/lib/developer-gateway-lan";
import { getClientIpFromRequest } from "@/lib/private-network";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ path?: string[] }> };

function clientLabelFromRequest(req: Request): { label: string; ip: string; ua: string } {
  const ip = getClientIpFromRequest(req) ?? "";
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 240);
  return {
    ip,
    ua,
    label: `${ip || "unknown"} · ${ua || "—"}`,
  };
}

async function handleProxy(req: Request, ctx: Ctx): Promise<Response> {
  const cfg = await getOrCreateAppConfig();
  if (!cfg.developerOllamaProxyEnabled) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const clientIpForPolicy = getClientIpFromRequest(req);
  if (!isDeveloperOllamaGatewayLanClient(clientIpForPolicy)) {
    return NextResponse.json(
      {
        error: "Forbidden",
        detail:
          "Developer Ollama gateway is LAN-only: the client address must be on this host’s local network (IPv4 same subnet as a server interface, or a private IPv6 address).",
      },
      { status: 403 }
    );
  }

  const maxConcurrent = cfg.developerOllamaProxyMaxConcurrent;
  await acquireDeveloperProxyForward(maxConcurrent);

  const { path: pathSegments } = await ctx.params;
  const segments = pathSegments ?? [];
  const routePath = segments.length > 0 ? `/${segments.join("/")}` : "/";
  const upstreamUrl = buildUpstreamUrlFromSegments(segments);
  const { label: clientLabel, ip: clientIp, ua: userAgent } = clientLabelFromRequest(req);

  let prepared: Awaited<ReturnType<typeof prepareForwardBody>> = { body: null, model: null };
  try {
    prepared = await prepareForwardBody(req);
  } catch {
    releaseDeveloperProxyForward(maxConcurrent);
    return NextResponse.json({ error: "Bad request body" }, { status: 400 });
  }

  const headers = filterProxyRequestHeaders(req);
  const upstreamAbort = new AbortController();
  const fetchInit: RequestInit = {
    method: req.method,
    headers,
    signal: upstreamAbort.signal,
  };
  if (prepared.body !== null) {
    fetchInit.body = prepared.body;
    if (prepared.body instanceof ReadableStream) {
      Object.assign(fetchInit, { duplex: "half" });
    }
  }

  const entryId = createProxyRequestId();
  const entry: DeveloperProxyEntry = {
    id: entryId,
    startedAt: Date.now(),
    clientLabel,
    clientIp,
    userAgent,
    method: req.method,
    routePath,
    model: prepared.model,
    status: "queued",
    stream: guessStreamObservationFromRoute(routePath),
    tokensOut: null,
    promptTokens: null,
    error: null,
  };
  await registerProxyEntry(entry);
  registerUpstreamAbort(entryId, upstreamAbort);
  if (req.signal.aborted) {
    upstreamAbort.abort();
  } else {
    req.signal.addEventListener("abort", () => upstreamAbort.abort(), { once: true });
  }

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, fetchInit);
  } catch (e) {
    const adminCancel = takeAdminProxyCancelled(entryId);
    const msg = adminCancel
      ? "Cancelled from admin dashboard"
      : e instanceof Error
        ? e.message
        : "Upstream fetch failed";
    await finishProxyRequest(entryId, "failed", msg);
    releaseDeveloperProxyForward(maxConcurrent);
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  const streamResponse = isObservingNdjsonResponse(upstream, routePath);
  updateProxyEntry(entryId, { stream: streamResponse });

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => upstream.statusText);
    await finishProxyRequest(entryId, "failed", errText.slice(0, 4000) || `HTTP ${upstream.status}`);
    releaseDeveloperProxyForward(maxConcurrent);
    return new Response(errText, {
      status: upstream.status,
      headers: upstream.headers,
    });
  }

  if (!upstream.body) {
    await finishProxyRequest(entryId, "completed", null);
    releaseDeveloperProxyForward(maxConcurrent);
    return new Response(null, { status: upstream.status, headers: upstream.headers });
  }

  if (streamResponse) {
    const observed = wrapNdjsonObservingStream(upstream.body, routePath, entryId);
    const out = new ReadableStream<Uint8Array>({
      async start(controller) {
        const reader = observed.getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) controller.enqueue(value);
          }
          await finishProxyRequest(entryId, "completed", null);
        } catch (e) {
          const adminCancel = takeAdminProxyCancelled(entryId);
          const msg = adminCancel
            ? "Cancelled from admin dashboard"
            : e instanceof Error
              ? e.message
              : "Stream error";
          await finishProxyRequest(entryId, "failed", msg);
        } finally {
          releaseDeveloperProxyForward(maxConcurrent);
          try {
            controller.close();
          } catch {
            /* ignore */
          }
        }
      },
    });
    return new Response(out, { status: upstream.status, headers: upstream.headers });
  }

  try {
    const buf = await upstream.arrayBuffer();
    await finishProxyRequest(entryId, "completed", null);
    releaseDeveloperProxyForward(maxConcurrent);
    return new Response(buf, { status: upstream.status, headers: upstream.headers });
  } catch (e) {
    const adminCancel = takeAdminProxyCancelled(entryId);
    const msg = adminCancel
      ? "Cancelled from admin dashboard"
      : e instanceof Error
        ? e.message
        : "Read error";
    await finishProxyRequest(entryId, "failed", msg);
    releaseDeveloperProxyForward(maxConcurrent);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}

export async function GET(req: Request, ctx: Ctx) {
  return handleProxy(req, ctx);
}

export async function POST(req: Request, ctx: Ctx) {
  return handleProxy(req, ctx);
}

export async function PUT(req: Request, ctx: Ctx) {
  return handleProxy(req, ctx);
}

export async function DELETE(req: Request, ctx: Ctx) {
  return handleProxy(req, ctx);
}

export async function PATCH(req: Request, ctx: Ctx) {
  return handleProxy(req, ctx);
}

export async function HEAD(req: Request, ctx: Ctx) {
  return handleProxy(req, ctx);
}
