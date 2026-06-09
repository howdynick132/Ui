import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getOrCreateAppConfig } from "@/lib/app-config";
import { getSessionUser } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { resolveEffectiveTheme } from "@/lib/theme";

export default async function AppGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const count = await prisma.user.count();
  if (count === 0) redirect("/setup");
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const appCfg = await getOrCreateAppConfig();
  const initialTheme = resolveEffectiveTheme(user.theme, appCfg.defaultTheme);

  return (
    <AppShell
      user={{
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        isAdmin: user.isAdmin,
      }}
      initialTheme={initialTheme}
    >
      {children}
    </AppShell>
  );
}
