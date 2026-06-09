import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { effectiveOllamaBase, ollamaUnloadModel } from "@/lib/ollama";

const bodySchema = z.object({
  model: z.string().min(1).max(200),
});

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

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
  try {
    const res = await ollamaUnloadModel(base, parsed.data.model.trim());
    await res.text().catch(() => "");
    if (!res.ok) {
      return NextResponse.json(
        { error: "Ollama unload failed", detail: res.statusText },
        { status: 502 }
      );
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ error: "Could not reach Ollama", detail: message }, { status: 503 });
  }
}
