import { NextResponse } from "next/server";
import { z } from "zod";
import { abortPullJob } from "@/lib/admin-ollama-pull";
import { getSessionUser } from "@/lib/auth";
import { isRecommendedOllamaPullModel } from "@/lib/recommended-ollama-models";
import prisma from "@/lib/prisma";
import { smartSearchModelName } from "@/lib/smart-search-server";

const bodySchema = z.object({
  jobId: z.string().min(1).max(80),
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

  const { jobId } = parsed.data;

  const job = await prisma.ollamaPullJob.findUnique({ where: { id: jobId } });
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }
  if (job.status !== "pulling") {
    return NextResponse.json({ error: "Job is not active" }, { status: 400 });
  }

  if (!user.isAdmin) {
    const isSmartSearch = job.modelName.trim() === smartSearchModelName().trim();
    if (!isRecommendedOllamaPullModel(job.modelName) && !isSmartSearch) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (job.startedById !== user.id) {
      return NextResponse.json(
        { error: "You can only cancel downloads you started." },
        { status: 403 }
      );
    }
  }

  abortPullJob(jobId);
  await prisma.ollamaPullJob.update({
    where: { id: jobId },
    data: {
      status: "cancelled",
      completedAt: new Date(),
      lastLine: "Cancelled",
    },
  });

  return NextResponse.json({ ok: true });
}
