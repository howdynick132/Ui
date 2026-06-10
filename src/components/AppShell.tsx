"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ThemeName } from "@/lib/theme";
import { useMatchMedia } from "@/lib/use-match-media";
import { ShellNavProvider } from "@/contexts/shell-nav-context";
import { ShellUserProvider } from "@/contexts/shell-user-context";
import { UserSettingsProvider, useUserSettingsContext } from "@/contexts/user-settings-context";
import { SearchPalette } from "./SearchPalette";
import { SettingsModal } from "./SettingsModal";
import { Sidebar } from "./Sidebar";
import { ThemeRoot } from "./ThemeRoot";

export type ShellUser = {
  id: string;
  email: string;
  displayName: string | null;
  isAdmin: boolean;
};

export function AppShell({
  user,
  initialTheme,
  children,
}: {
  user: ShellUser;
  initialTheme: ThemeName;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isWide = useMatchMedia("(min-width: 768px)");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchPaletteOpen, setSearchPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeName>(initialTheme);

  const closeMobileNav = useCallback(() => setMobileNavOpen(false), []);
  const openMobileNav = useCallback(() => setMobileNavOpen(true), []);

  const navContextValue = useMemo(
    () => ({
      openNav: openMobileNav,
      closeNav: closeMobileNav,
      toggleNav: () => setMobileNavOpen((o) => !o),
    }),
    [openMobileNav, closeMobileNav]
  );

  useEffect(() => {
    setTheme(initialTheme);
  }, [initialTheme]);

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const v = localStorage.getItem("sidebar-collapsed");
        if (v === "1") setCollapsed(true);
      } catch {
        /* ignore */
      }
    });
  }, []);

  useEffect(() => {
    function onOpenSettings() {
      setSettingsOpen(true);
    }
    window.addEventListener("settings:open", onOpenSettings);
    return () => window.removeEventListener("settings:open", onOpenSettings);
  }, []);

  useEffect(() => {
    closeMobileNav();
  }, [pathname, closeMobileNav]);

  useEffect(() => {
    if (isWide) closeMobileNav();
  }, [isWide, closeMobileNav]);

  useEffect(() => {
    if (isWide || !mobileNavOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isWide, mobileNavOpen]);

  useEffect(() => {
    if (isWide || !mobileNavOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") closeMobileNav();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isWide, mobileNavOpen, closeMobileNav]);

  function toggle() {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem("sidebar-collapsed", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  const sidebarChromeProps = {
    user,
    onOpenSearchPalette: () => setSearchPaletteOpen(true),
    onOpenSettings: () => setSettingsOpen(true),
  };

  return (
    <ShellUserProvider user={user}>
      <UserSettingsProvider>
        <AppShellInner
          user={user}
          theme={theme}
          setTheme={setTheme}
          navContextValue={navContextValue}
          isWide={isWide}
          collapsed={collapsed}
          mobileNavOpen={mobileNavOpen}
          searchPaletteOpen={searchPaletteOpen}
          settingsOpen={settingsOpen}
          sidebarChromeProps={sidebarChromeProps}
          toggle={toggle}
          closeMobileNav={closeMobileNav}
          setSearchPaletteOpen={setSearchPaletteOpen}
          setSettingsOpen={setSettingsOpen}
        >
          {children}
        </AppShellInner>
      </UserSettingsProvider>
    </ShellUserProvider>
  );
}

function AppShellInner({
  user,
  theme,
  setTheme,
  navContextValue,
  isWide,
  collapsed,
  mobileNavOpen,
  searchPaletteOpen,
  settingsOpen,
  sidebarChromeProps,
  toggle,
  closeMobileNav,
  setSearchPaletteOpen,
  setSettingsOpen,
  children,
}: {
  user: ShellUser;
  theme: ThemeName;
  setTheme: (t: ThemeName) => void;
  navContextValue: { openNav: () => void; closeNav: () => void; toggleNav: () => void };
  isWide: boolean;
  collapsed: boolean;
  mobileNavOpen: boolean;
  searchPaletteOpen: boolean;
  settingsOpen: boolean;
  sidebarChromeProps: {
    user: ShellUser;
    onOpenSearchPalette: () => void;
    onOpenSettings: () => void;
  };
  toggle: () => void;
  closeMobileNav: () => void;
  setSearchPaletteOpen: (v: boolean) => void;
  setSettingsOpen: (v: boolean) => void;
  children: React.ReactNode;
}) {
  const settingsCtx = useUserSettingsContext();
  const settingsCtxRef = useRef(settingsCtx);
  settingsCtxRef.current = settingsCtx;
  const handleSettingsThemeChange = useCallback((t: ThemeName) => {
    setTheme(t);
    settingsCtxRef.current?.updateLocal({ resolvedTheme: t });
  }, [setTheme]);

  useEffect(() => {
    if (!user.isAdmin || !settingsCtx?.settings?.notifyServerAttention) return;
    const id = window.setInterval(() => {
      void (async () => {
        const { pollServerAlerts, notifyServerAlert } = await import("@/lib/notification-service");
        const alerts = await pollServerAlerts();
        for (const a of alerts) notifyServerAlert(a);
      })();
    }, 120_000);
    return () => window.clearInterval(id);
  }, [user.isAdmin, settingsCtx?.settings?.notifyServerAttention]);

  return (
      <ShellNavProvider value={navContextValue}>
        <ThemeRoot theme={theme} />
        <div className="flex h-dvh w-full overflow-hidden bg-[var(--background)]">
          {isWide ? (
            <div
              className="app-sidebar-dock"
              data-collapsed={collapsed || undefined}
            >
              <Sidebar
                {...sidebarChromeProps}
                presentation="docked"
                collapsed={collapsed}
                onCollapse={toggle}
              />
            </div>
          ) : (
            <>
              <div
                className={`app-sidebar-drawer-overlay fixed inset-0 z-[var(--z-drawer-overlay)] bg-[var(--overlay)] md:hidden ${
                  mobileNavOpen ? "opacity-100" : "pointer-events-none opacity-0"
                }`}
                aria-hidden={!mobileNavOpen}
                onClick={closeMobileNav}
              />
              <div
                className={`app-sidebar-drawer-panel fixed inset-y-0 left-0 z-[var(--z-drawer)] flex h-dvh w-[var(--sidebar-expanded-w)] max-w-[min(var(--sidebar-expanded-w),100vw)] shrink-0 flex-col ${
                  mobileNavOpen
                    ? "translate-x-0 shadow-2xl"
                    : "pointer-events-none -translate-x-full"
                }`}
                aria-hidden={!mobileNavOpen}
              >
                <Sidebar
                  {...sidebarChromeProps}
                  presentation="drawer"
                  onCollapse={closeMobileNav}
                />
              </div>
            </>
          )}

          <main className="relative flex min-h-0 min-w-0 flex-1 flex-col transition-[margin,padding] duration-[var(--motion-slow)] ease-[var(--ease-ui)]">
            <div className="min-h-0 min-w-0 flex-1">{children}</div>
          </main>
          <SearchPalette open={searchPaletteOpen} onClose={() => setSearchPaletteOpen(false)} />
          <SettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            onResolvedThemeChange={handleSettingsThemeChange}
          />
        </div>
      </ShellNavProvider>
  );
}
