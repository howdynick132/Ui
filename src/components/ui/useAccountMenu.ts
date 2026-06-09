"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

export function useAccountMenu(onOpenSettings: () => void) {
  const router = useRouter();
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }, [router]);

  const openSettings = useCallback(() => {
    onOpenSettings();
  }, [onOpenSettings]);

  const goAdmin = useCallback(() => {
    router.push("/admin");
  }, [router]);

  return {
    logoutConfirmOpen,
    setLogoutConfirmOpen,
    logout,
    openSettings,
    goAdmin,
  };
}

export type AccountMenuItemsOptions = {
  isAdmin: boolean;
  onSettings: () => void;
  onAdmin: () => void;
  onLogout: () => void;
};

export function buildAccountMenuItems({
  isAdmin,
  onSettings,
  onAdmin,
  onLogout,
}: AccountMenuItemsOptions) {
  const items = [
    { label: "Settings", onClick: onSettings },
    ...(isAdmin ? [{ label: "Admin", onClick: onAdmin }] : []),
    { label: "Log out", onClick: onLogout, danger: true as const },
  ];
  return items;
}
