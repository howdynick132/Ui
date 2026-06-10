"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAccountMenuWithConfirm } from "@/components/ui/AccountMenu";
import { ConfirmModalPill } from "@/components/UiModal";
import { UserAvatar } from "@/components/UserAvatar";
import { useShellUser } from "@/contexts/shell-user-context";
import { useUserSettingsContext } from "@/contexts/user-settings-context";

export function HeaderAccountMenu() {
  const user = useShellUser();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuLayout, setMenuLayout] = useState<{
    left: number;
    top: number;
    width: number;
  } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const portalRef = useRef<HTMLDivElement>(null);
  const account = useAccountMenuWithConfirm(() => {
    window.dispatchEvent(new Event("settings:open"));
  });
  const settingsCtx = useUserSettingsContext();

  useEffect(() => {
    if (!menuOpen) return;
    function place() {
      const btn = btnRef.current;
      if (!btn) return;
      const width = 200;
      const gap = 8;
      const r = btn.getBoundingClientRect();
      let left = r.left;
      left = Math.max(gap, Math.min(left, window.innerWidth - width - gap));
      const top = r.bottom + gap;
      setMenuLayout({ left, top, width });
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
      if (wrapRef.current?.contains(t)) return;
      if (portalRef.current?.contains(t)) return;
      setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  if (!user) return null;

  return (
    <>
      <div ref={wrapRef}>
        <button
          ref={btnRef}
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          title={user.displayName || user.email}
          aria-label="Account menu"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className="ui-icon-button p-0 focus-visible:outline-none"
        >
          <UserAvatar
            userId={user.id}
            email={user.email}
            displayName={user.displayName}
            profilePictureUrl={settingsCtx?.settings?.profilePictureUrl}
            className="ui-avatar h-9 w-9 text-xs font-semibold"
          />
        </button>
      </div>

      {typeof document !== "undefined" && menuOpen && menuLayout ? (
        createPortal(
          <div
            ref={portalRef}
            role="menu"
            className="ui-menu py-1"
            style={{
              position: "fixed",
              left: menuLayout.left,
              top: menuLayout.top,
              width: menuLayout.width,
              zIndex: 1150,
            }}
          >
            <button
              type="button"
              role="menuitem"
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
                role="menuitem"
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
              role="menuitem"
              className="ui-menu-item ui-menu-item-danger"
              onClick={() => {
                setMenuOpen(false);
                account.setLogoutConfirmOpen(true);
              }}
            >
              Log out
            </button>
          </div>,
          document.body
        )
      ) : null}

      <account.LogoutConfirm />
    </>
  );
}
