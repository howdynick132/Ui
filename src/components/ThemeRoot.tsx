"use client";

import { useLayoutEffect } from "react";
import type { ThemeName } from "@/lib/theme";

export function ThemeRoot({ theme }: { theme: ThemeName }) {
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.style.colorScheme = theme === "light" ? "light" : "dark";
  }, [theme]);

  return null;
}
