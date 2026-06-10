import { RadixIcon } from "@/components/ui/RadixIcon";

export type SettingsSectionId =
  | "account"
  | "chat"
  | "memory"
  | "data"
  | "search"
  | "voice-display"
  | "notifications"
  | "about";

export const SETTINGS_NAV: {
  id: SettingsSectionId;
  label: string;
  icon: string;
  searchText: string;
}[] = [
  {
    id: "account",
    label: "Account",
    icon: "person",
    searchText: "account display name profile picture password timezone delete chat confirm email",
  },
  {
    id: "chat",
    label: "Chat",
    icon: "chat-bubble",
    searchText:
      "chat assistant name response style answer length explain creativity follow-up technical summarize auto title suggested prompts default model ai instructions",
  },
  {
    id: "memory",
    label: "Memory",
    icon: "bookmark",
    searchText: "memory automatic save ask before remember review clear",
  },
  {
    id: "data",
    label: "Data",
    icon: "archive",
    searchText: "data clear chats export download",
  },
  {
    id: "search",
    label: "Search",
    icon: "magnifying-glass",
    searchText: "search web autonomy results source links",
  },
  {
    id: "voice-display",
    label: "Voice & Display",
    icon: "mixer-horizontal",
    searchText: "voice display theme light dark system text size density sound effects chime",
  },
  {
    id: "notifications",
    label: "Notifications",
    icon: "bell",
    searchText: "notifications reply finished download model ready server attention admin",
  },
  {
    id: "about",
    label: "About",
    icon: "info-circled",
    searchText: "about storage version beta support diagnostics help contact",
  },
];

export function SettingsNavIcon({ name, active }: { name: string; active: boolean }) {
  return <RadixIcon name={name} className={`h-[18px] w-[18px] ${active ? "" : "opacity-70"}`} />;
}
