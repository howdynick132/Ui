import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { recencyWhere, SMART_SEARCH_BATCH_SIZE } from "@/lib/smart-search-server";
import { SMART_SEARCH_RECENCY } from "@/lib/smart-search-shared";

const bodySchema = z.object({
  recency: z.enum(SMART_SEARCH_RECENCY),
});

/** Returns ordered chat ids for the recency window and how many 50-chat batches will run. */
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
    return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  }

  const { recency } = parsed.data;
  const rows = await prisma.chat.findMany({
    where: { userId: user.id, projectId: null, ...recencyWhere(recency) },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });

  const orderedIds = rows.map((r) => r.id);
  const batchCount = orderedIds.length === 0 ? 0 : Math.ceil(orderedIds.length / SMART_SEARCH_BATCH_SIZE);

  return NextResponse.json({ orderedIds, batchCount });
}
