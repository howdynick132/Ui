import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { getOrCreateAppConfig } from "@/lib/app-config";
import { forceFinalizeStaleProxyRow, hasLiveUpstreamAbort } from "@/lib/developer-ollama-proxy-registry";
import prisma from "@/lib/prisma";

/**
 * Active rows older than this with no `endedAt` are auto-closed only when this process has no live
 * upstream `fetch` for them (avoids killing legitimately long requests on this worker).
 */
const STALE_ACTIVE_MS = 30 * 60 * 1000;

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const cfg = await getOrCreateAppConfig();
  const now = Date.now();

  const staleCutoff = new Date(now - STALE_ACTIVE_MS);
  const staleRows = await prisma.developerOllamaProxyRequest.findMany({
    where: { endedAt: null, createdAt: { lt: staleCutoff } },
    select: { id: true },
  });
  for (const r of staleRows) {
    if (hasLiveUpstreamAbort(r.id)) continue;
    await forceFinalizeStaleProxyRow(r.id, "Closed automatically (exceeded inactivity window)");
  }

  const activeRows = await prisma.developerOllamaProxyRequest.findMany({
    where: { endedAt: null },
    orderBy: { createdAt: "desc" },
  });

  const history = await prisma.developerOllamaProxyRequest.findMany({
    where: { endedAt: { not: null } },
    orderBy: { endedAt: "desc" },
    take: 100,
  });

  const active = activeRows.map((h) => ({
    id: h.id,
    startedAt: h.createdAt.getTime(),
    elapsedMs: Math.max(0, now - h.createdAt.getTime()),
    clientLabel: `${h.clientIp || "unknown"} · ${(h.userAgent || "").slice(0, 120)}`,
    clientIp: h.clientIp,
    userAgent: h.userAgent,
    method: h.method,
    routePath: h.routePath,
    model: h.model,
    status: h.status,
    stream: h.stream,
    tokensOut: h.tokensOut,
    promptTokens: h.promptTokens,
    error: h.error,
  }));

  return NextResponse.json(
    {
      gatewayBasePath: "/api",
      developerOllamaProxyEnabled: cfg.developerOllamaProxyEnabled,
      developerOllamaProxyLanOnly: true,
      developerOllamaProxyMaxConcurrent: cfg.developerOllamaProxyMaxConcurrent,
      active,
      history: history.map((h) => ({
        id: h.id,
        createdAt: h.createdAt.toISOString(),
        endedAt: h.endedAt?.toISOString() ?? null,
        clientIp: h.clientIp,
        userAgent: h.userAgent,
        method: h.method,
        routePath: h.routePath,
        model: h.model,
        status: h.status,
        stream: h.stream,
        tokensOut: h.tokensOut,
        promptTokens: h.promptTokens,
        durationMs: h.durationMs,
        error: h.error,
      })),
    },
    {
      headers: {
        "Cache-Control": "no-store, must-revalidate",
      },
    }
  );
}
