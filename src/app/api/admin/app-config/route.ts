import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { getOrCreateAppConfig, invalidateAppConfigCache } from "@/lib/app-config";
import { applyOllamaNumParallelFromAdmin } from "@/lib/ollama-system-config";
import { getModelSelectorHiddenFromDb } from "@/lib/model-selector-visibility";
import prisma from "@/lib/prisma";
import { searxngHealth } from "@/lib/searxng-client";
import { isPrivateOrLocalHost } from "@/lib/private-network";
import { resolveReachableSearxngBaseUrl } from "@/lib/searxng-resolve";

const themeSchema = z.enum(["light", "dark"]);

const searxngUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((u) => {
    try {
      const parsed = new URL(u);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
      return isPrivateOrLocalHost(parsed.hostname);
    } catch {
      return false;
    }
  }, "Use http(s)://127.0.0.1, localhost, host.docker.internal, or a private LAN address");

const patchSchema = z.object({
  globalSystemPrompt: z.string().max(100_000).optional(),
  defaultTheme: themeSchema.nullable().optional(),
  repetitionLoopProtectionEnabled: z.boolean().optional(),
  autoModelContextEnabled: z.boolean().optional(),
  manualModelNumCtx: z.number().int().min(512).max(128_000).optional(),
  maxConcurrentChatStreams: z.number().int().min(1).max(8).optional(),
  ollamaModelKeepAliveMinutes: z.number().int().min(5).max(60).optional(),
  webSearchEnabled: z.boolean().optional(),
  searxngBaseUrl: searxngUrlSchema.optional(),
  webSearchAmount: z.enum(["less", "normal", "more"]).optional(),
  webSearchRegionMode: z.enum(["auto", "manual"]).optional(),
  webSearchRegion: z.string().max(32).nullable().optional(),
  webSearchSafeSearch: z.number().int().min(0).max(2).optional(),
  modelSelectorHiddenNames: z.array(z.string().min(1).max(300)).max(500).optional(),
  developerOllamaProxyEnabled: z.boolean().optional(),
  developerOllamaProxyMaxConcurrent: z.number().int().min(1).max(64).nullable().optional(),
});

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const cfg = await getOrCreateAppConfig();
  const hiddenNames = await getModelSelectorHiddenFromDb();
  const probeUrl = await resolveReachableSearxngBaseUrl(cfg);
  const health = await searxngHealth(probeUrl);
  return NextResponse.json({
    globalSystemPrompt: cfg.globalSystemPrompt,
    defaultTheme: cfg.defaultTheme,
    repetitionLoopProtectionEnabled: cfg.repetitionLoopProtectionEnabled,
    autoModelContextEnabled: cfg.autoModelContextEnabled,
    manualModelNumCtx: cfg.manualModelNumCtx,
    maxConcurrentChatStreams: cfg.maxConcurrentChatStreams,
    ollamaModelKeepAliveMinutes: cfg.ollamaModelKeepAliveMinutes,
    webSearchEnabled: cfg.webSearchEnabled,
    searxngBaseUrl: cfg.searxngBaseUrl,
    webSearchAmount: cfg.webSearchAmount,
    webSearchRegionMode: cfg.webSearchRegionMode,
    webSearchRegion: cfg.webSearchRegion,
    webSearchSafeSearch: cfg.webSearchSafeSearch,
    modelSelectorHiddenNames: [...hiddenNames],
    searxngHealth: {
      ok: health.ok,
      latencyMs: health.latencyMs,
      error: health.error,
    },
    developerOllamaProxyEnabled: cfg.developerOllamaProxyEnabled,
    developerOllamaProxyLanOnly: true,
    developerOllamaProxyMaxConcurrent: cfg.developerOllamaProxyMaxConcurrent,
  });
}

export async function PATCH(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "No changes" }, { status: 400 });
  }

  await getOrCreateAppConfig();

  if (data.modelSelectorHiddenNames !== undefined) {
    const serialized = JSON.stringify(
      [...new Set(data.modelSelectorHiddenNames.map((s) => s.trim()).filter(Boolean))].sort()
    );
    try {
      await prisma.$executeRaw`
        UPDATE "AppConfig"
        SET "modelSelectorHiddenNames" = ${serialized},
            "updatedAt" = ${new Date()}
        WHERE "id" = 'default'
      `;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.toLowerCase().includes("no such column")) {
        return NextResponse.json(
          {
            error:
              "Database is missing the model selector column. Run: npx prisma migrate deploy (or npx prisma db push), then restart the app.",
            detail: msg,
          },
          { status: 503 }
        );
      }
      throw e;
    }
  }

  const rest = { ...data };
  delete rest.modelSelectorHiddenNames;
  const restUpdate = {
    ...(rest.globalSystemPrompt !== undefined
      ? { globalSystemPrompt: rest.globalSystemPrompt }
      : {}),
    ...(rest.defaultTheme !== undefined ? { defaultTheme: rest.defaultTheme } : {}),
    ...(rest.repetitionLoopProtectionEnabled !== undefined
      ? { repetitionLoopProtectionEnabled: rest.repetitionLoopProtectionEnabled }
      : {}),
    ...(rest.autoModelContextEnabled !== undefined
      ? { autoModelContextEnabled: rest.autoModelContextEnabled }
      : {}),
    ...(rest.manualModelNumCtx !== undefined ? { manualModelNumCtx: rest.manualModelNumCtx } : {}),
    ...(rest.maxConcurrentChatStreams !== undefined
      ? { maxConcurrentChatStreams: rest.maxConcurrentChatStreams }
      : {}),
    ...(rest.ollamaModelKeepAliveMinutes !== undefined
      ? { ollamaModelKeepAliveMinutes: rest.ollamaModelKeepAliveMinutes }
      : {}),
    ...(rest.webSearchEnabled !== undefined ? { webSearchEnabled: rest.webSearchEnabled } : {}),
    ...(rest.searxngBaseUrl !== undefined ? { searxngBaseUrl: rest.searxngBaseUrl.trim() } : {}),
    ...(rest.webSearchAmount !== undefined ? { webSearchAmount: rest.webSearchAmount } : {}),
    ...(rest.webSearchRegionMode !== undefined ? { webSearchRegionMode: rest.webSearchRegionMode } : {}),
    ...(rest.webSearchRegion !== undefined
      ? { webSearchRegion: rest.webSearchRegion === null ? null : rest.webSearchRegion.trim() || null }
      : {}),
    ...(rest.webSearchSafeSearch !== undefined ? { webSearchSafeSearch: rest.webSearchSafeSearch } : {}),
    ...(rest.developerOllamaProxyEnabled !== undefined
      ? { developerOllamaProxyEnabled: rest.developerOllamaProxyEnabled }
      : {}),
    ...(rest.developerOllamaProxyMaxConcurrent !== undefined
      ? { developerOllamaProxyMaxConcurrent: rest.developerOllamaProxyMaxConcurrent }
      : {}),
  };

  if (Object.keys(restUpdate).length > 0) {
    await prisma.appConfig.update({
      where: { id: "default" },
      data: restUpdate,
    });
  }

  invalidateAppConfigCache();

  let ollamaConcurrency: Awaited<ReturnType<typeof applyOllamaNumParallelFromAdmin>> | null =
    null;
  if (rest.maxConcurrentChatStreams !== undefined) {
    ollamaConcurrency = await applyOllamaNumParallelFromAdmin(rest.maxConcurrentChatStreams);
  }

  const cfg = await getOrCreateAppConfig();
  const hiddenNames = await getModelSelectorHiddenFromDb();
  const probeUrl = await resolveReachableSearxngBaseUrl(cfg);
  const health = await searxngHealth(probeUrl);
  return NextResponse.json({
    globalSystemPrompt: cfg.globalSystemPrompt,
    defaultTheme: cfg.defaultTheme,
    repetitionLoopProtectionEnabled: cfg.repetitionLoopProtectionEnabled,
    autoModelContextEnabled: cfg.autoModelContextEnabled,
    manualModelNumCtx: cfg.manualModelNumCtx,
    maxConcurrentChatStreams: cfg.maxConcurrentChatStreams,
    ollamaModelKeepAliveMinutes: cfg.ollamaModelKeepAliveMinutes,
    webSearchEnabled: cfg.webSearchEnabled,
    searxngBaseUrl: cfg.searxngBaseUrl,
    webSearchAmount: cfg.webSearchAmount,
    webSearchRegionMode: cfg.webSearchRegionMode,
    webSearchRegion: cfg.webSearchRegion,
    webSearchSafeSearch: cfg.webSearchSafeSearch,
    modelSelectorHiddenNames: [...hiddenNames],
    searxngHealth: {
      ok: health.ok,
      latencyMs: health.latencyMs,
      error: health.error,
    },
    developerOllamaProxyEnabled: cfg.developerOllamaProxyEnabled,
    developerOllamaProxyLanOnly: true,
    developerOllamaProxyMaxConcurrent: cfg.developerOllamaProxyMaxConcurrent,
    ...(ollamaConcurrency ? { ollamaConcurrency } : {}),
  });
}
