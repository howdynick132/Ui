"use client";

import { NewChatIcon, ProjectsIcon, SearchIcon } from "@/components/sidebar-icons";

export type SidebarPrimaryNavKey = "new-chat" | "search" | "projects";

export const SIDEBAR_PRIMARY_NAV = [
  { key: "new-chat", label: "New chat", title: "New chat", Icon: NewChatIcon },
  { key: "search", label: "Search chats", title: "Search chats", Icon: SearchIcon },
  { key: "projects", label: "Projects", title: "Projects", Icon: ProjectsIcon },
] as const;

type SidebarPrimaryNavButtonProps = {
  item: (typeof SIDEBAR_PRIMARY_NAV)[number];
  active?: boolean;
  compact?: boolean;
  onClick: () => void;
};

export function SidebarPrimaryNavButton({
  item,
  active,
  compact,
  onClick,
}: SidebarPrimaryNavButtonProps) {
  const { Icon, label, title } = item;
  if (compact) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        aria-label={title}
        className={`sidebar-action-row sidebar-primary-rail focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
          active ? "sidebar-primary-active" : "hover:bg-[var(--sidebar-item-hover)]"
        }`}
      >
        <Icon />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`sidebar-nav-item focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
        active ? "sidebar-nav-item-active" : ""
      }`}
    >
      <span className="sidebar-nav-icon-slot">
        <span className="sidebar-nav-icon">
          <Icon />
        </span>
      </span>
      <span className="sidebar-nav-label">{label}</span>
    </button>
  );
}
