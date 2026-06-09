import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import {
  buildAnalyticsPayload,
  rangeToStartMs,
  type AnalyticsRange,
} from "@/lib/admin-analytics";
import prisma from "@/lib/prisma";

const rangeSchema = z.enum(["7d", "30d", "90d", "365d"]);

export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const parsed = rangeSchema.safeParse(searchParams.get("range") ?? "7d");
  const range: AnalyticsRange = parsed.success ? parsed.data : "7d";
  const startMs = rangeToStartMs(range);

  const rows = await prisma.message.findMany({
    where: {
      role: "assistant",
      createdAt: { gte: new Date(startMs) },
    },
    select: {
      id: true,
      createdAt: true,
      content: true,
      responseMeta: true,
      chat: {
        select: {
          id: true,
          model: true,
          userId: true,
          user: {
            select: { displayName: true, email: true },
          },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const payload = buildAnalyticsPayload(rows, range);
  return NextResponse.json(payload);
}
