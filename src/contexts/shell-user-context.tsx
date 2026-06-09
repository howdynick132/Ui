"use client";

import { createContext, useContext } from "react";
import type { ShellUser } from "@/components/AppShell";

const ShellUserContext = createContext<ShellUser | null>(null);

export function ShellUserProvider({
  user,
  children,
}: {
  user: ShellUser;
  children: React.ReactNode;
}) {
  return <ShellUserContext.Provider value={user}>{children}</ShellUserContext.Provider>;
}

export function useShellUser() {
  return useContext(ShellUserContext);
}
