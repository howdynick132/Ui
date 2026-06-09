import { NextResponse } from "next/server";
import { reconcileStalePullJobs, serializePullJob } from "@/lib/admin-ollama-pull";
import { getSessionUser } from "@/lib/auth";
import { getOrCreateAppConfig } from "@/lib/app-config";
import { ensureUiModelCalibratedIfNeeded, resolveNumCtxForUi } from "@/lib/model-context-calibration";
import {
  effectiveOllamaBase,
  ensureOllamaModelReadyOrThrow,
  fetchOllamaModels,
  modelLooksLoaded,
  ollamaKeepAliveFromAppConfigMinutes,
} from "@/lib/ollama";
import prisma from "@/lib/prisma";
import { smartSearchModelName } from "@/lib/smart-search-server";

/** Loads the smart-search model into Ollama memory (may take a while on cold start). */
export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const base = effectiveOllamaBase(user);
  const model = smartSearchModelName();
  const appCfg = await getOrCreateAppConfig();
  const ollamaKeepAlive = ollamaKeepAliveFromAppConfigMinutes(appCfg.ollamaModelKeepAliveMinutes);

  let catalog: string[];
  try {
    await reconcileStalePullJobs();
    catalog = await fetchOllamaModels(base);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Could not reach Ollama";
    return NextResponse.json({ error: message, model }, { status: 503 });
  }

  const activeJob = await prisma.ollamaPullJob.findFirst({
    where: { modelName: model, status: "pulling" },
    orderBy: { createdAt: "desc" },
    include: { startedBy: { select: { email: true, displayName: true } } },
  });

  if (!modelLooksLoaded(catalog, model)) {
    return NextResponse.json({
      ok: false,
      model,
      reason: "not_installed" as const,
      job: activeJob ? serializePullJob(activeJob) : null,
    });
  }

  try {
    await ensureUiModelCalibratedIfNeeded({
      baseUrl: base,
      modelName: model,
      keepAlive: ollamaKeepAlive,
    });
  } catch {
    /* non-fatal */
  }
  const numCtx = await resolveNumCtxForUi({ appCfg, baseUrl: base, modelName: model });

  try {
    await ensureOllamaModelReadyOrThrow(base, model, { numCtx, keepAlive: ollamaKeepAlive });
    return NextResponse.json({ ok: true, model });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Warmup failed";
    return NextResponse.json({ ok: false, model, reason: "load_failed" as const, error: message });
  }
}
