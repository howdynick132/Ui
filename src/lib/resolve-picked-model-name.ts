/**
 * Picks a stable model name: keep current if still in catalog, else user default if
 * available, else the first catalog entry, else empty.
 */
export function resolvePickedModelName(
  catalog: { name: string }[],
  previous: string,
  userDefault: string | null | undefined
): string {
  const names = new Set(catalog.map((m) => m.name));
  const p = previous.trim();
  if (p && names.has(p)) return p;
  const u = (userDefault ?? "").trim();
  if (u && names.has(u)) return u;
  if (catalog.length > 0) return catalog[0]!.name;
  return "";
}
