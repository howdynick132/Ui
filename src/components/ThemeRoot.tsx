"use client";

import { useEffect, useLayoutEffect } from "react";
import type { ThemeName } from "@/lib/theme";
import { readSystemThemePreference } from "@/lib/theme";

export function ThemeRoot({ theme }: { theme: ThemeName }) {
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.style.colorScheme = theme === "light" ? "light" : "dark";
  }, [theme]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    function onChange() {
      const pref = document.documentElement.getAttribute("data-theme-pref");
      if (pref === "system") {
        const resolved = readSystemThemePreference();
        document.documentElement.setAttribute("data-theme", resolved);
        document.documentElement.style.colorScheme = resolved === "light" ? "light" : "dark";
      }
    }
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return null;
}
