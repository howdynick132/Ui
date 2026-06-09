import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";

export default async function HomePage() {
  const count = await prisma.user.count();
  if (count === 0) redirect("/setup");
  const user = await getSessionUser();
  if (!user) redirect("/login");
  redirect("/chat");
}
