import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getOrCreateAppConfig } from "@/lib/app-config";
import { getModelSelectorHiddenFromDb } from "@/lib/model-selector-visibility";
import { clearStaleUserDefaultForCatalog } from "@/lib/clear-default-model-for-ollama-delete";
import {
  effectiveOllamaBase,
  fetchOllamaLoadedModelNames,
  fetchOllamaModelCatalogWithCapabilities,
} from "@/lib/ollama";

const emptyModelsPayload = {
  models: [] as { name: string; parameterSize?: string; capabilities?: string[] }[],
  loadedNames: [] as string[],
  userDefaultModel: null as string | null,
};

export async function GET() {
  let user;
  try {
    user = await getSessionUser();
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json(
      {
        error: "Database unavailable",
        detail: message,
        baseUrl: "",
        ...emptyModelsPayload,
      },
      { status: 503 }
    );
  }

  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const base = effectiveOllamaBase(user);
  await getOrCreateAppConfig();
  const hidden = await getModelSelectorHiddenFromDb();
  try {
    const [models, loadedNames] = await Promise.all([
      fetchOllamaModelCatalogWithCapabilities(base),
      fetchOllamaLoadedModelNames(base),
    ]);
    const visible = models.filter((m) => !hidden.has(m.name));
    const catalogNames = new Set(models.map((m) => m.name));
    const userDefaultModel = await clearStaleUserDefaultForCatalog(
      user.id,
      user.defaultModel,
      catalogNames,
    );
    return NextResponse.json({
      models: visible,
      loadedNames,
      userDefaultModel,
      baseUrl: base,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json(
      {
        error: "Could not reach Ollama",
        detail: message,
        baseUrl: base,
        ...emptyModelsPayload,
        userDefaultModel: user.defaultModel ?? null,
      },
      { status: 503 }
    );
  }
}
