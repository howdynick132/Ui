export type ChatListItem = {
  id: string;
  title: string;
  model: string;
  updatedAt: string;
  /** Server-side active stream (persists across full reload until job ends). */
  streamActive?: boolean;
};

const MS_DAY = 86_400_000;

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Section heading for a chat's last activity (local calendar). */
export function chatSectionLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Earlier";

  const diffDays = Math.round((startOfDay(now).getTime() - startOfDay(d).getTime()) / MS_DAY);

  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays <= 4) return "Past 3 days";
  if (diffDays <= 7) return "Previous 7 days";
  if (diffDays <= 30) return "Previous 30 days";
  if (diffDays > 365) return "Over a year ago";

  try {
    return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  } catch {
    return "Earlier";
  }
}

/** Compact stamp for sidebar rows (e.g. 38m, 2d, Dec 15). */
export function relativeSidebarTime(iso: string): string {
  const d = new Date(iso);
  const ms = Date.now() - d.getTime();
  if (Number.isNaN(d.getTime()) || ms < 0) return "now";
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const days = Math.floor(hr / 24);
  if (days < 14) return `${days}d`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Friendlier labels for command palette list (e.g. Last Sunday). */
export function paletteListTimestamp(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";

  const diffDays = Math.round((startOfDay(now).getTime() - startOfDay(d).getTime()) / MS_DAY);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) {
    const wd = d.toLocaleDateString(undefined, { weekday: "long" });
    return `Last ${wd}`;
  }
  if (diffDays <= 30) return `${diffDays} days ago`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** Sidebar / palette section order (fixed labels first, then month buckets, etc.). */
const SECTION_ORDER = [
  "Today",
  "Yesterday",
  "Past 3 days",
  "Previous 7 days",
  "Previous 30 days",
] as const;

function sortChatsNewestFirst(chats: ChatListItem[]) {
  chats.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export function groupChatsByTimeSection(
  list: ChatListItem[]
): { label: string; chats: ChatListItem[] }[] {
  const map = new Map<string, ChatListItem[]>();

  for (const c of list) {
    const label = chatSectionLabel(c.updatedAt);
    const arr = map.get(label);
    if (arr) arr.push(c);
    else map.set(label, [c]);
  }

  const out: { label: string; chats: ChatListItem[] }[] = [];

  for (const label of SECTION_ORDER) {
    const chats = map.get(label);
    if (chats?.length) {
      sortChatsNewestFirst(chats);
      out.push({ label, chats });
      map.delete(label);
    }
  }

  const rest = [...map.entries()].filter(([, chats]) => chats.length > 0);
  rest.sort((a, b) => {
    const ta = Math.max(...a[1].map((c) => new Date(c.updatedAt).getTime()));
    const tb = Math.max(...b[1].map((c) => new Date(c.updatedAt).getTime()));
    return tb - ta;
  });

  for (const [label, chats] of rest) {
    sortChatsNewestFirst(chats);
    out.push({ label, chats });
  }

  return out;
}
