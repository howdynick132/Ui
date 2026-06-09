import prisma from "@/lib/prisma";

/**
 * After an Ollama model is removed from disk, unset it as the saved default for every
 * account that had that exact name (shared server Ollama install).
 */
export async function clearUserDefaultModelsMatching(deletedName: string): Promise<void> {
  const name = deletedName.trim();
  if (!name) return;
  await prisma.user.updateMany({
    where: { defaultModel: name },
    data: { defaultModel: null },
  });
}

/**
 * If the user's saved default is not in Ollama's catalog (e.g. model removed via CLI), clear it in the DB.
 */
export async function clearStaleUserDefaultForCatalog(
  userId: string,
  defaultModel: string | null | undefined,
  catalogModelNames: ReadonlySet<string>,
): Promise<string | null> {
  const dm = defaultModel?.trim();
  if (!dm) return null;
  if (catalogModelNames.has(dm)) return dm;
  await prisma.user.update({
    where: { id: userId },
    data: { defaultModel: null },
  });
  return null;
}
