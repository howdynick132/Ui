import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { clearUserDefaultModelsMatching } from "@/lib/clear-default-model-for-ollama-delete";
import { deleteModelContextCalibrationForOllamaModel } from "@/lib/model-context-calibration";
import { envOllamaBase, ollamaDeleteModel } from "@/lib/ollama";

const bodySchema = z.object({
  name: z.string().min(1).max(200),
});

export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const base = envOllamaBase();
  const name = parsed.data.name.trim();

  try {
    const res = await ollamaDeleteModel(base, name);
    const text = await res.text().catch(() => "");
    if (!res.ok) {
      return NextResponse.json(
        { error: "Ollama delete failed", detail: text || res.statusText },
        { status: 502 }
      );
    }
    await clearUserDefaultModelsMatching(name);
    await deleteModelContextCalibrationForOllamaModel({ modelName: name, ollamaBaseUrl: base });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ error: "Could not reach Ollama", detail: message }, { status: 503 });
  }
}
