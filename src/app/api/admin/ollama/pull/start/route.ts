import { NextResponse } from "next/server";
import { z } from "zod";
import {
  reconcileStalePullJobs,
  schedulePullJob,
  serializePullJob,
} from "@/lib/admin-ollama-pull";
import { getSessionUser } from "@/lib/auth";
import { isRecommendedOllamaPullModel } from "@/lib/recommended-ollama-models";
import { envOllamaBase } from "@/lib/ollama";
import prisma from "@/lib/prisma";
import { smartSearchModelName } from "@/lib/smart-search-server";

const bodySchema = z.object({
  name: z.string().min(1).max(200).trim(),
});

export async function POST(req: Request) {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const user = await prisma.user.findUnique({ where: { id: sessionUser.id } });
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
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

    const name = parsed.data.name;
    const isSmartSearchPull = name.trim() === smartSearchModelName().trim();
    if (!user.isAdmin && !isRecommendedOllamaPullModel(name) && !isSmartSearchPull) {
      return NextResponse.json(
        {
          error:
            "Only administrators can pull that model. Use a recommended model from Download models, or ask an admin.",
        },
        { status: 403 }
      );
    }

    await reconcileStalePullJobs();

    const existing = await prisma.ollamaPullJob.findFirst({
      where: { modelName: name, status: "pulling" },
      include: { startedBy: { select: { email: true, displayName: true } } },
    });
    if (existing) {
      return NextResponse.json({
        job: serializePullJob(existing),
        alreadyRunning: true,
      });
    }

    const job = await prisma.ollamaPullJob.create({
      data: {
        modelName: name,
        status: "pulling",
        progress: 0,
        startedById: user.id,
      },
      include: { startedBy: { select: { email: true, displayName: true } } },
    });

    const base = envOllamaBase();
    schedulePullJob(job.id, name, base);

    return NextResponse.json({ job: serializePullJob(job), alreadyRunning: false });
  } catch (e) {
    console.error("[admin/ollama/pull/start]", e);
    const message =
      e instanceof Error ? e.message : "Failed to start download";
    const hint =
      /does not exist|no such table/i.test(message)
        ? " Run: npx prisma migrate deploy"
        : "";
    return NextResponse.json({ error: `${message}${hint}` }, { status: 500 });
  }
}
