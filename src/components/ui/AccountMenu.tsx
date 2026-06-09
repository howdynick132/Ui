"use client";

import { ConfirmModalPill } from "@/components/UiModal";
import { buildAccountMenuItems, useAccountMenu } from "@/components/ui/useAccountMenu";

export function AccountLogoutConfirm({
  open,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  return (
    <ConfirmModalPill
      open={open}
      title="Log out"
      message="You will need to sign in again to use Local Chat."
      confirmLabel="Log out"
      cancelLabel="Cancel"
      danger
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}

export function useAccountMenuWithConfirm(onOpenSettings: () => void) {
  const menu = useAccountMenu(onOpenSettings);
  return {
    ...menu,
    menuItems: (isAdmin: boolean, closeMenu: () => void) =>
      buildAccountMenuItems({
        isAdmin,
        onSettings: () => {
          closeMenu();
          menu.openSettings();
        },
        onAdmin: () => {
          closeMenu();
          menu.goAdmin();
        },
        onLogout: () => {
          closeMenu();
          menu.setLogoutConfirmOpen(true);
        },
      }),
    LogoutConfirm: () => (
      <AccountLogoutConfirm
        open={menu.logoutConfirmOpen}
        onCancel={() => menu.setLogoutConfirmOpen(false)}
        onConfirm={menu.logout}
      />
    ),
  };
}
