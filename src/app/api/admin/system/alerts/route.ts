import { NextResponse } from "next/server";
import si from "systeminformation";
import { requireAdmin } from "@/lib/admin-auth";
import prisma from "@/lib/prisma";

type Alert = {
  id: string;
  severity: "warning" | "error";
  message: string;
  href: string;
};

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const alerts: Alert[] = [];

  try {
    const fsSize = await si.fsSize();
    const rootFs = fsSize.find((f) => f.mount === "/") ?? fsSize[0];
    if (rootFs && rootFs.use >= 90) {
      alerts.push({
        id: "storage-full",
        severity: rootFs.use >= 95 ? "error" : "warning",
        message: `Server storage is ${rootFs.use.toFixed(0)}% full`,
        href: "/admin/server",
      });
    }
  } catch {
    alerts.push({
      id: "storage-unavailable",
      severity: "warning",
      message: "Could not read server storage status",
      href: "/admin/server",
    });
  }

  const since = new Date(Date.now() - 15 * 60 * 1000);
  const recentFailures = await prisma.loginFailure.count({
    where: { createdAt: { gte: since } },
  });
  if (recentFailures >= 20) {
    alerts.push({
      id: "login-throttle",
      severity: "warning",
      message: "Unusual number of failed sign-in attempts",
      href: "/admin/users",
    });
  }

  return NextResponse.json({ alerts });
}
