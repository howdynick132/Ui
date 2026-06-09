export type ThemeName = "light" | "dark";

export function resolveEffectiveTheme(
  userTheme: string | null | undefined,
  defaultTheme: string | null | undefined
): ThemeName {
  if (userTheme === "light" || userTheme === "dark") return userTheme;
  if (defaultTheme === "light" || defaultTheme === "dark") return defaultTheme;
  return "dark";
}
