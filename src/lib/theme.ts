export type ThemeName = "light" | "dark";
export type ThemePreference = ThemeName | "system";

export function resolveEffectiveTheme(
  userTheme: string | null | undefined,
  defaultTheme: string | null | undefined,
  systemPref: ThemeName = "dark"
): ThemeName {
  if (userTheme === "light" || userTheme === "dark") return userTheme;
  if (userTheme === "system") return systemPref;
  if (defaultTheme === "light" || defaultTheme === "dark") return defaultTheme;
  return "dark";
}

export function readSystemThemePreference(): ThemeName {
  if (typeof window === "undefined") return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}
