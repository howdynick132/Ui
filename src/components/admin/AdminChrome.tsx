"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MobileNavMenuButton } from "@/components/MobileNavMenuButton";

const TABS = [
  { href: "/admin", label: "Users", match: (p: string) => p === "/admin" },
  { href: "/admin/analytics", label: "Analytics", match: (p: string) => p.startsWith("/admin/analytics") },
  { href: "/admin/settings", label: "Settings", match: (p: string) => p.startsWith("/admin/settings") },
  { href: "/admin/developer", label: "Developer", match: (p: string) => p.startsWith("/admin/developer") },
  { href: "/admin/server", label: "Hardware", match: (p: string) => p.startsWith("/admin/server") },
];

export function AdminChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--background)]">
      <header className="admin-shell-header shrink-0 px-3 py-3 sm:px-4">
        <div className="flex items-center gap-2">
          <MobileNavMenuButton />
          <nav className="admin-tabs-scroll min-w-0 flex-1" aria-label="Admin sections">
            {TABS.map((t) => {
              const active = t.match(pathname);
              return (
                <Link
                  key={t.href}
                  href={t.href}
                  className={`admin-tab shrink-0 px-3 py-2 text-sm font-medium ${
                    active
                      ? "admin-tab-active text-[var(--foreground)]"
                      : "text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {t.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
    </div>
  );
}
