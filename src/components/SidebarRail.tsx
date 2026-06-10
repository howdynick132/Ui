"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAccountMenuWithConfirm } from "@/components/ui/AccountMenu";
import { SidebarPrimaryNavButton, SIDEBAR_PRIMARY_NAV, type SidebarPrimaryNavKey } from "@/components/SidebarPrimaryNav";
import { SidebarPanelIcon } from "@/components/sidebar-icons";
import { UserAvatar } from "@/components/UserAvatar";
import { useUserSettingsContext } from "@/contexts/user-settings-context";
import type { ShellUser } from "./AppShell";

export function SidebarRail({
  user,
  onExpand,
  onOpenSearchPalette,
  onOpenSettings,
}: {
  user: ShellUser;
  onExpand: () => void;
  onOpenSearchPalette: () => void;
  onOpenSettings: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const account = useAccountMenuWithConfirm(onOpenSettings);
  const settingsCtx = useUserSettingsContext();
  const [menuLayout, setMenuLayout] = useState<{
    left: number;
    bottom: number;
    width: number;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const accountBtnRef = useRef<HTMLButtonElement>(null);
  const menuPortalRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    function place() {
      const btn = accountBtnRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const width = 200;
      let left = r.left + r.width / 2 - width / 2;
      left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
      const bottom = window.innerHeight - r.top + 8;
      setMenuLayout({ left, bottom, width });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (menuRef.current?.contains(t)) return;
      if (menuPortalRef.current?.contains(t)) return;
      setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menuOpen]);

  function runPrimaryNavAction(key: SidebarPrimaryNavKey) {
    if (key === "new-chat") router.push("/chat");
    else if (key === "search") onOpenSearchPalette();
    else router.push("/projects");
  }

  function primaryNavActive(key: SidebarPrimaryNavKey) {
    return key === "projects" && Boolean(pathname?.startsWith("/projects"));
  }

  const menuPanel =
    menuOpen && menuLayout ? (
      <div
        ref={menuPortalRef}
        className="ui-menu py-1"
        style={{
          position: "fixed",
          left: menuLayout.left,
          bottom: menuLayout.bottom,
          width: menuLayout.width,
          zIndex: 1150,
        }}
      >
        <button
          type="button"
          className="ui-menu-item"
          onClick={() => {
            setMenuOpen(false);
            account.openSettings();
          }}
        >
          Settings
        </button>
        {user.isAdmin ? (
          <button
            type="button"
            className="ui-menu-item"
            onClick={() => {
              setMenuOpen(false);
              account.goAdmin();
            }}
          >
            Admin
          </button>
        ) : null}
        <button
          type="button"
          className="ui-menu-item ui-menu-item-danger"
          onClick={() => {
            setMenuOpen(false);
            account.setLogoutConfirmOpen(true);
          }}
        >
          Log out
        </button>
      </div>
    ) : null;

  return (
    <aside
      className="flex h-full w-[var(--sidebar-rail-w)] shrink-0 flex-col items-center border-r border-[var(--sidebar-border)] bg-[var(--sidebar)] py-3"
      aria-label="Collapsed navigation"
    >
      <button
        type="button"
        onClick={onExpand}
        title="Open sidebar"
        aria-label="Open sidebar"
        className="sidebar-icon-button flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-transparent text-[var(--muted)] hover:border-[var(--sidebar-border)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
      >
        <SidebarPanelIcon />
      </button>
      <div className="sidebar-primary-stack mt-1 items-center px-0">
        {SIDEBAR_PRIMARY_NAV.map((item) => (
          <SidebarPrimaryNavButton
            key={item.key}
            item={item}
            compact
            active={primaryNavActive(item.key)}
            onClick={() => runPrimaryNavAction(item.key)}
          />
        ))}
      </div>

      <div className="min-h-0 flex-1" />

      <div ref={menuRef} className="flex shrink-0 flex-col items-center pb-1">
        <button
          ref={accountBtnRef}
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          title={user.displayName || user.email}
          aria-label="Account menu"
          aria-expanded={menuOpen}
          className="p-0 transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)]"
        >
          <UserAvatar
            userId={user.id}
            email={user.email}
            displayName={user.displayName}
            profilePictureUrl={settingsCtx?.settings?.profilePictureUrl}
            className="ui-avatar h-10 w-10 text-sm font-semibold"
          />
        </button>
      </div>

      {typeof document !== "undefined" && menuPanel ? createPortal(menuPanel, document.body) : null}
      <account.LogoutConfirm />
    </aside>
  );
}
