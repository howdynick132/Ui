import prisma from "@/lib/prisma";

/**
 * After a process restart, in-memory stream registry is empty but DB may still
 * mark messages as `streaming` or Deep Research `in_progress`. Normalize so UI can recover.
 */
export async function cleanupStaleStreamMessagesOnBoot(): Promise<void> {
  try {
    const rows = await prisma.message.findMany({
      where: {
        role: "assistant",
        NOT: { responseMeta: null },
        OR: [
          { responseMeta: { contains: '"streaming":true' } },
          { responseMeta: { contains: '"streaming": true' } },
          { responseMeta: { contains: '"phase":"in_progress"' } },
        ],
      },
      select: { id: true, responseMeta: true },
    });
    for (const row of rows) {
      if (!row.responseMeta?.trim()) continue;
      let meta: Record<string, unknown>;
      try {
        meta = JSON.parse(row.responseMeta) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (meta.streaming === true) {
        await prisma.message.update({
          where: { id: row.id },
          data: {
            responseMeta: JSON.stringify({
              ...meta,
              streaming: false,
              streamInterrupted: true,
            }),
          },
        });
        continue;
      }
      const dr = meta.deepResearch as Record<string, unknown> | undefined;
      if (dr && typeof dr === "object" && dr.phase === "in_progress") {
        const planTitle =
          typeof dr.planTitle === "string" && dr.planTitle.trim()
            ? dr.planTitle.trim().slice(0, 200)
            : "Research plan";
        const userTaskPreview =
          typeof dr.userTaskPreview === "string" ? dr.userTaskPreview.slice(0, 240) : "";
        let items = dr.items;
        if (!Array.isArray(items)) items = [];
        const nextDr = {
          version: 1,
          phase: "awaiting_start" as const,
          planTitle,
          items,
          userTaskPreview,
        };
        await prisma.message.update({
          where: { id: row.id },
          data: {
            responseMeta: JSON.stringify({
              ...meta,
              deepResearch: nextDr,
            }),
          },
        });
      }
    }
  } catch (e) {
    console.warn("[stream-boot-cleanup]", e);
  }
}
