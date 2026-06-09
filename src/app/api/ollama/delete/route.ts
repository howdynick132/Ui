import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { clearUserDefaultModelsMatching } from "@/lib/clear-default-model-for-ollama-delete";
import { deleteModelContextCalibrationForOllamaModel } from "@/lib/model-context-calibration";
import { effectiveOllamaBase, ollamaDeleteModel } from "@/lib/ollama";
import prisma from "@/lib/prisma";

const bodySchema = z.object({
  name: z.string().min(1).max(200),
});

export async function POST(req: Request) {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const row = await prisma.user.findUnique({ where: { id: session.id } });
  if (!row?.isAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const user = session;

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

  const base = effectiveOllamaBase(user);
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
