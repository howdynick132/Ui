"use client";

import { SidebarPanelIcon } from "@/components/sidebar-icons";
import { useShellNav } from "@/contexts/shell-nav-context";

export function MobileNavMenuButton() {
  const nav = useShellNav();
  if (!nav) return null;
  return (
    <button
      type="button"
      onClick={nav.openNav}
      className="hidden h-9 w-9 max-md:inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent text-[var(--foreground)] transition-colors hover:border-[var(--sidebar-border)] hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
      aria-label="Open menu"
      title="Open menu"
    >
      <SidebarPanelIcon className="h-5 w-5" />
    </button>
  );
}
