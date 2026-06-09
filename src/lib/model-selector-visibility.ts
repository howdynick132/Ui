import prisma from "@/lib/prisma";

/** AppConfig.modelSelectorHiddenNames: JSON string array of model names hidden from selectors. */

export function parseModelSelectorHiddenNames(raw: string | null | undefined): Set<string> {
  if (raw == null || raw === "") return new Set();
  try {
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return new Set();
    const out = new Set<string>();
    for (const x of arr) {
      if (typeof x === "string" && x.length > 0 && x.length <= 300) out.add(x);
    }
    return out;
  } catch {
    return new Set();
  }
}

export function serializeModelSelectorHiddenNames(hidden: Set<string>): string {
  return JSON.stringify([...hidden].sort());
}

/** Reads the column via raw SQL so it works even when the Prisma client cache omits new fields on `findUnique`. */
export async function getModelSelectorHiddenFromDb(): Promise<Set<string>> {
  try {
    const rows = await prisma.$queryRaw<Array<{ modelSelectorHiddenNames: string }>>`
      SELECT "modelSelectorHiddenNames" FROM "AppConfig" WHERE "id" = 'default' LIMIT 1
    `;
    return parseModelSelectorHiddenNames(rows[0]?.modelSelectorHiddenNames);
  } catch {
    return new Set();
  }
}
