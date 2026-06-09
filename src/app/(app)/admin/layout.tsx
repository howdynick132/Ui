import { redirect } from "next/navigation";
import { AdminChrome } from "@/components/admin/AdminChrome";
import { getSessionUser } from "@/lib/auth";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!user.isAdmin) redirect("/chat");

  return <AdminChrome>{children}</AdminChrome>;
}
