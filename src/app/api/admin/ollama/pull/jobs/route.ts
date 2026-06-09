import { NextResponse } from "next/server";
import { reconcileStalePullJobs, serializePullJob } from "@/lib/admin-ollama-pull";
import { getSessionUser } from "@/lib/auth";
import { RECOMMENDED_OLLAMA_PULL_MODEL_NAME_SET } from "@/lib/recommended-ollama-models";
import prisma from "@/lib/prisma";
import { smartSearchModelName } from "@/lib/smart-search-server";

export async function GET() {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const user = await prisma.user.findUnique({ where: { id: sessionUser.id } });
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await reconcileStalePullJobs();

    const includeStarter = { startedBy: { select: { email: true, displayName: true } as const } };

    const nonAdminModelNames = [
      ...new Set([...RECOMMENDED_OLLAMA_PULL_MODEL_NAME_SET, smartSearchModelName()]),
    ];

    const active = await prisma.ollamaPullJob.findMany({
      where: {
        status: "pulling",
        ...(user.isAdmin ? {} : { modelName: { in: nonAdminModelNames } }),
      },
      orderBy: { createdAt: "asc" },
      include: includeStarter,
    });

    const recent = await prisma.ollamaPullJob.findMany({
      where: {
        status: { in: ["completed", "failed", "cancelled"] },
        ...(user.isAdmin ? {} : { modelName: { in: nonAdminModelNames } }),
      },
      orderBy: { completedAt: "desc" },
      take: 25,
      include: includeStarter,
    });

    return NextResponse.json({
      active: active.map(serializePullJob),
      recent: recent.map(serializePullJob),
    });
  } catch (e) {
    console.error("[admin/ollama/pull/jobs]", e);
    const message = e instanceof Error ? e.message : "Failed to list jobs";
    return NextResponse.json({ error: message, active: [], recent: [] }, { status: 500 });
  }
}
