import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { getOrCreateAppConfig } from "@/lib/app-config";
import { getModelSelectorHiddenFromDb } from "@/lib/model-selector-visibility";
import {
  envOllamaBase,
  fetchOllamaLoadedModelNames,
  fetchOllamaModelCatalog,
} from "@/lib/ollama";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const base = envOllamaBase();
  await getOrCreateAppConfig();
  const hidden = await getModelSelectorHiddenFromDb();
  try {
    const [models, loadedNames] = await Promise.all([
      fetchOllamaModelCatalog(base),
      fetchOllamaLoadedModelNames(base),
    ]);
    return NextResponse.json({
      models,
      loadedNames,
      baseUrl: base,
      modelSelectorHiddenNames: [...hidden],
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json(
      {
        error: "Could not reach Ollama",
        detail: message,
        baseUrl: base,
        models: [] as { name: string; parameterSize?: string }[],
        loadedNames: [] as string[],
        modelSelectorHiddenNames: [...hidden],
      },
      { status: 503 }
    );
  }
}
