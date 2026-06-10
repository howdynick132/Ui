import type { ThemeName } from "@/lib/theme";
import { readSystemThemePreference, resolveEffectiveTheme } from "@/lib/theme";
import type { UserSettingsData } from "@/lib/user-settings-types";

export function applyDisplayPreferences(settings: Partial<UserSettingsData> | null | undefined) {
  if (typeof document === "undefined" || !settings) return;

  let theme: ThemeName = settings.resolvedTheme ?? "dark";
  if (settings.theme === "system") {
    theme = resolveEffectiveTheme("system", null, readSystemThemePreference());
  } else if (settings.theme === "light" || settings.theme === "dark") {
    theme = settings.theme;
  }

  document.documentElement.setAttribute("data-theme-pref", settings.theme ?? "");
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme === "light" ? "light" : "dark";

  if (settings.textSize) {
    document.documentElement.setAttribute("data-text-size", settings.textSize);
  }
  if (settings.chatDensity) {
    document.documentElement.setAttribute("data-chat-density", settings.chatDensity);
  }
}
