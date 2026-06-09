/** Two-letter avatar label: first + last initial when possible (matches common profile chips). */
export function sidebarAccountInitials(displayName: string | null, email: string): string {
  const dn = displayName?.trim();
  if (dn) {
    const parts = dn.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      const a = parts[0][0];
      const b = parts[parts.length - 1][0];
      if (a && b) return `${a}${b}`.toUpperCase();
    }
    if (dn.length >= 2) return dn.slice(0, 2).toUpperCase();
    return dn[0].toUpperCase();
  }
  const e = email.trim();
  if (e.length >= 2) return e.slice(0, 2).toUpperCase();
  return (e[0] ?? "?").toUpperCase();
}
