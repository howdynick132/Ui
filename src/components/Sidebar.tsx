"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AiStatusRingSpinner } from "@/components/AiStatusScan";
import { useAccountMenuWithConfirm } from "@/components/ui/AccountMenu";
import { EmptyState } from "@/components/ui/EmptyState";
import { SidebarChatSkeleton } from "@/components/ui/Skeleton";
import { SidebarPrimaryNavButton, SIDEBAR_PRIMARY_NAV, type SidebarPrimaryNavKey } from "@/components/SidebarPrimaryNav";
import { ConfirmModal, PromptModal } from "@/components/UiModal";
import { SidebarPanelIcon } from "@/components/sidebar-icons";
import {
  type ChatListItem,
  groupChatsByTimeSection,
} from "@/lib/chat-time-sections";
import {
  isChatStreamActive,
  useActiveChatStreamPresenceGeneration,
} from "@/lib/active-chat-stream-store";
import { UserAvatar } from "@/components/UserAvatar";
import { useUserSettingsContext } from "@/contexts/user-settings-context";
import type { ShellUser } from "./AppShell";

function ChatRowMoreIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden
    >
      <circle cx="12" cy="5" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="12" cy="19" r="2" />
    </svg>
  );
}


function activeChatIdFromPath(pathname: string | null): string | null {
  const direct = pathname?.match(/^\/chat\/([^/]+)$/);
  if (direct?.[1]) return direct[1];
  const project = pathname?.match(/^\/projects\/[^/]+\/chat\/([^/]+)$/);
  return project?.[1] ?? null;
}

export function Sidebar({
  user,
  presentation = "docked",
  collapsed = false,
  onCollapse,
  onOpenSearchPalette,
  onOpenSettings,
}: {
  user: ShellUser;
  /** `drawer`: collapse control closes the off-canvas panel (narrow screens). */
  presentation?: "docked" | "drawer";
  /** Desktop dock: icon column stays fixed; labels and chat list clip away. */
  collapsed?: boolean;
  onCollapse: () => void;
  onOpenSearchPalette: () => void;
  onOpenSettings: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  /** Re-render when a chat gains/loses a local stream entry so spinners stay accurate (not on every token). */
  useActiveChatStreamPresenceGeneration();
  const [chats, setChats] = useState<ChatListItem[]>([]);
  const [chatsLoading, setChatsLoading] = useState(true);
  const [chatsError, setChatsError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ id: string; title: string } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const account = useAccountMenuWithConfirm(onOpenSettings);
  const settingsCtx = useUserSettingsContext();
  const menuRef = useRef<HTMLDivElement>(null);
  const accountRowRef = useRef<HTMLButtonElement>(null);
  const menuPortalRef = useRef<HTMLDivElement>(null);
  const chatMenuPortalRef = useRef<HTMLDivElement>(null);
  const [menuLayout, setMenuLayout] = useState<{
    left: number;
    bottom: number;
    width: number;
  } | null>(null);
  const [chatMenuLayout, setChatMenuLayout] = useState<{
    id: string;
    title: string;
    left: number;
    top: number;
  } | null>(null);
  /**
   * Defer chat list body (sections, relative times) until after mount so SSR and the browser
   * agree — server TZ/locale vs client would otherwise change labels / tree and break hydration.
   */
  const [sidebarListReady, setSidebarListReady] = useState(false);
  /** Defer route-derived styles until mount — avoids pathname / layout edge mismatches on hydrate. */
  const [navRouteReady, setNavRouteReady] = useState(false);

  const loadChats = useCallback(async (opts?: { silent?: boolean }) => {
    setChatsError(null);
    if (!opts?.silent) setChatsLoading(true);
    try {
      const r = await fetch("/api/chats");
      if (!r.ok) {
        setChatsError("Could not load chats.");
        return;
      }
      const d = (await r.json()) as { chats?: ChatListItem[] };
      let list = [...(d.chats ?? [])];

      const activeChatId = activeChatIdFromPath(pathname ?? null);
      if (activeChatId && !list.some((c) => c.id === activeChatId)) {
        const gr = await fetch(`/api/chats/${activeChatId}`);
        if (gr.ok) {
          const gd = (await gr.json()) as { chat?: ChatListItem };
          if (gd.chat) list.push(gd.chat);
        }
      }

      const seen = new Set<string>();
      list = list.filter((c) => {
        if (seen.has(c.id)) return false;
        seen.add(c.id);
        return true;
      });
      list.sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
      setChats(list);
    } catch {
      setChatsError("Could not load chats.");
    } finally {
      setChatsLoading(false);
    }
  }, [pathname]);

  useEffect(() => {
    setSidebarListReady(true);
    setNavRouteReady(true);
    queueMicrotask(() => {
      void loadChats();
    });
  }, [loadChats]);

  useEffect(() => {
    function onRefresh() {
      void loadChats({ silent: true });
    }
    window.addEventListener("chats:refresh", onRefresh);
    return () => window.removeEventListener("chats:refresh", onRefresh);
  }, [loadChats]);

  const anyServerStreamActive = chats.some((c) => c.streamActive);
  /** Background streams finish without this tab dispatching `chats:refresh` — keep list in sync. */
  useEffect(() => {
    if (!anyServerStreamActive) return;
    const t = window.setInterval(() => void loadChats({ silent: true }), 4000);
    return () => clearInterval(t);
  }, [anyServerStreamActive, loadChats]);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    function place() {
      const btn = accountRowRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const width = Math.max(180, r.width);
      let left = r.left;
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
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, [menuOpen]);

  useLayoutEffect(() => {
    if (!chatMenuLayout) return;
    const id = chatMenuLayout.id;
    function place() {
      setChatMenuLayout((prev) => {
        if (!prev || prev.id !== id) return prev;
        const btn = document.querySelector<HTMLButtonElement>(
          `[data-chat-menu-trigger="${CSS.escape(prev.id)}"]`
        );
        if (!btn) return prev;
        const r = btn.getBoundingClientRect();
        const menuWidth = 168;
        const menuHeight = 92;
        let left = r.right - menuWidth;
        left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));
        let top = r.bottom + 4;
        if (top + menuHeight > window.innerHeight - 8) top = Math.max(8, r.top - menuHeight - 4);
        if (prev.left === left && prev.top === top) return prev;
        return { ...prev, left, top };
      });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [chatMenuLayout]);

  useEffect(() => {
    if (!chatMenuLayout) return;
    function onDocMouseDown(e: MouseEvent) {
      const t = e.target as Node;
      if (chatMenuPortalRef.current?.contains(t)) return;
      const el = t instanceof Element ? t : null;
      if (el?.closest("[data-chat-menu-trigger]")) return;
      setChatMenuLayout(null);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [chatMenuLayout]);


  async function applyRename(id: string, title: string) {
    await fetch(`/api/chats/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: title.trim() }),
    });
    void loadChats({ silent: true });
  }

  async function applyDelete(id: string) {
    await fetch(`/api/chats/${id}`, { method: "DELETE" });
    void loadChats({ silent: true });
    const activeId = activeChatIdFromPath(pathname ?? null);
    if (activeId === id) router.push("/chat");
  }

  const chatSections = useMemo(
    () => (sidebarListReady ? groupChatsByTimeSection(chats) : []),
    [sidebarListReady, chats]
  );

  const projectsActive = navRouteReady && (pathname?.startsWith("/projects") ?? false);

  function runPrimaryNavAction(key: SidebarPrimaryNavKey) {
    if (key === "new-chat") router.push("/chat");
    else if (key === "search") onOpenSearchPalette();
    else router.push("/projects");
  }

  function primaryNavActive(key: SidebarPrimaryNavKey) {
    return key === "projects" && projectsActive;
  }

  return (
    <aside
      className={`sidebar-shell border-r border-[var(--sidebar-border)] ${presentation === "drawer" ? "sidebar-drawer w-[var(--sidebar-expanded-w)] shrink-0" : ""}`}
    >
      <div className="sidebar-top">
        <div className="sidebar-brand-row">
          <button
            type="button"
            onClick={onCollapse}
            title={
              presentation === "drawer"
                ? "Close menu"
                : collapsed
                  ? "Expand sidebar"
                  : "Collapse sidebar"
            }
            aria-label={
              presentation === "drawer"
                ? "Close menu"
                : collapsed
                  ? "Expand sidebar"
                  : "Collapse sidebar"
            }
            className="sidebar-collapse-btn shrink-0"
          >
            <SidebarPanelIcon className="h-5 w-5" />
          </button>
          <span className="sidebar-brand" aria-hidden={collapsed && presentation === "docked"}>
            <span className="sidebar-brand-title">Local Chat</span>
          </span>
        </div>
        <nav className="sidebar-nav-stack" aria-label="Sidebar">
          {SIDEBAR_PRIMARY_NAV.map((item) => (
            <SidebarPrimaryNavButton
              key={item.key}
              item={item}
              active={primaryNavActive(item.key)}
              onClick={() => runPrimaryNavAction(item.key)}
            />
          ))}
        </nav>
      </div>

      <div className="sidebar-scroll">
        {chatsError ? (
          <div className="py-3" style={{ paddingInline: "var(--sidebar-item-inset)" }}>
            <p className="ui-error-banner text-sm">{chatsError}</p>
            <button
              type="button"
              onClick={() => void loadChats()}
              className="mt-2 text-sm text-[var(--foreground)] underline-offset-2 hover:underline"
            >
              Retry
            </button>
          </div>
        ) : chatsLoading || !sidebarListReady ? (
          <SidebarChatSkeleton />
        ) : chats.length === 0 ? (
          <div style={{ paddingInline: "var(--sidebar-item-inset)" }}>
            <EmptyState
              className="py-6 [&_p]:text-sm"
              title="No chats yet"
              description="Start a new conversation from New chat."
            />
          </div>
        ) : (
          <>
            <div className="sidebar-section-label">Recents</div>
            <div className="sidebar-chat-list">
              {chatSections.map((section, si) => (
                <div key={section.label}>
                  {si > 0 ? (
                    <div className="sidebar-subsection-label">{section.label}</div>
                  ) : null}
                  {section.chats.map((c) => {
                    const active = activeChatIdFromPath(pathname ?? null) === c.id;
                    const streamBusy =
                      isChatStreamActive(c.id) || c.streamActive === true;
                    const menuOpenForRow = chatMenuLayout?.id === c.id;
                    return (
                      <div
                        key={c.id}
                        className={`sidebar-chat-row group ${
                          active ? "sidebar-chat-row-active" : ""
                        }`}
                      >
                        <Link
                          href={`/chat/${c.id}`}
                          title={c.title}
                          className="sidebar-chat-link flex items-center gap-2"
                        >
                          {streamBusy ? (
                            <span
                              className="flex shrink-0 items-center"
                              title="Assistant is replying…"
                              aria-label="Assistant is replying"
                            >
                              <AiStatusRingSpinner className="h-3.5 w-3.5 text-[var(--foreground)]" />
                            </span>
                          ) : null}
                          <span className="truncate">{c.title}</span>
                        </Link>
                        <button
                          type="button"
                          data-chat-menu-trigger={c.id}
                          aria-label={`Chat actions for ${c.title}`}
                          aria-expanded={menuOpenForRow}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setMenuOpen(false);
                            const btn = e.currentTarget;
                            const r = btn.getBoundingClientRect();
                            const menuWidth = 168;
                            const menuHeight = 92;
                            let left = r.right - menuWidth;
                            left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));
                            let top = r.bottom + 4;
                            if (top + menuHeight > window.innerHeight - 8) {
                              top = Math.max(8, r.top - menuHeight - 4);
                            }
                            setChatMenuLayout((prev) =>
                              prev?.id === c.id ? null : { id: c.id, title: c.title, left, top }
                            );
                          }}
                          className={`sidebar-chat-more ${
                            menuOpenForRow ? "sidebar-chat-more-visible" : ""
                          }`}
                        >
                          <ChatRowMoreIcon className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="sidebar-footer relative" ref={menuRef}>
        <button
          ref={accountRowRef}
          type="button"
          aria-label="Account menu"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => {
            setChatMenuLayout(null);
            setMenuOpen((o) => !o);
          }}
          className="sidebar-footer-account focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <span className="sidebar-nav-icon-slot">
            <UserAvatar
              userId={user.id}
              email={user.email}
              displayName={user.displayName}
              profilePictureUrl={settingsCtx?.settings?.profilePictureUrl}
              className="ui-avatar h-8 w-8 text-xs font-semibold"
            />
          </span>
          <span className="sidebar-footer-text flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-sm font-medium leading-tight text-[var(--foreground)]">
              {user.displayName || user.email}
            </span>
            <span className="truncate text-xs leading-tight text-[var(--muted)]">
              {user.isAdmin ? "Admin" : "Account"}
            </span>
          </span>
        </button>
      </div>

      {typeof document !== "undefined" && menuOpen && menuLayout ? (
        createPortal(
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
          </div>,
          document.body
        )
      ) : null}

      {typeof document !== "undefined" && chatMenuLayout ? (
        createPortal(
          <div
            ref={chatMenuPortalRef}
            role="menu"
            aria-label="Chat actions"
            className="ui-menu py-1"
            style={{
              position: "fixed",
              left: chatMenuLayout.left,
              top: chatMenuLayout.top,
              width: 168,
              zIndex: 1200,
            }}
          >
            <button
              type="button"
              role="menuitem"
              className="ui-menu-item"
              onClick={() => {
                const { id, title } = chatMenuLayout;
                setChatMenuLayout(null);
                setRenameTarget({ id, title });
              }}
            >
              Edit name
            </button>
            <button
              type="button"
              role="menuitem"
              className="ui-menu-item ui-menu-item-danger"
              onClick={() => {
                const { id } = chatMenuLayout;
                setChatMenuLayout(null);
                if (settingsCtx?.settings?.confirmBeforeDeleteChats === false) {
                  void applyDelete(id);
                } else {
                  setDeleteId(id);
                }
              }}
            >
              Delete chat
            </button>
          </div>,
          document.body
        )
      ) : null}

      <PromptModal
        open={!!renameTarget}
        title="Rename chat"
        defaultValue={renameTarget?.title ?? ""}
        confirmLabel="Save"
        onCancel={() => setRenameTarget(null)}
        onConfirm={(newTitle) => {
          const t = renameTarget;
          setRenameTarget(null);
          if (t) void applyRename(t.id, newTitle);
        }}
      />
      <ConfirmModal
        open={!!deleteId}
        title="Delete chat"
        message="Delete this chat? This cannot be undone."
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteId(null)}
        onConfirm={async () => {
          const id = deleteId;
          if (id) await applyDelete(id);
        }}
      />
      <account.LogoutConfirm />
    </aside>
  );
}
