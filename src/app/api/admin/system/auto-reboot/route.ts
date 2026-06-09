import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { normalizeAutoRebootClockHour } from "@/lib/auto-reboot-schedule";
import { getOrCreateAppConfig, invalidateAppConfigCache } from "@/lib/app-config";
import prisma from "@/lib/prisma";

const patchSchema = z.object({
  autoRebootEnabled: z.boolean().optional(),
  /** Clock hour 0–23 for daily reboot at that local time. */
  autoRebootHours: z.number().int().min(0).max(23).optional(),
  autoRebootMinute: z.number().int().min(0).max(59).optional(),
});

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const cfg = await getOrCreateAppConfig();
  return NextResponse.json({
    autoRebootEnabled: cfg.autoRebootEnabled,
    autoRebootHours: normalizeAutoRebootClockHour(cfg.autoRebootHours),
    autoRebootMinute: cfg.autoRebootMinute,
    lastAutoRebootAt: cfg.lastAutoRebootAt?.toISOString() ?? null,
  });
}

export async function PATCH(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  if (Object.keys(d).length === 0) {
    return NextResponse.json({ error: "No changes" }, { status: 400 });
  }

  await prisma.appConfig.update({
    where: { id: "default" },
    data: {
      ...(d.autoRebootEnabled !== undefined ? { autoRebootEnabled: d.autoRebootEnabled } : {}),
      ...(d.autoRebootHours !== undefined ? { autoRebootHours: d.autoRebootHours } : {}),
      ...(d.autoRebootMinute !== undefined ? { autoRebootMinute: d.autoRebootMinute } : {}),
    },
  });

  invalidateAppConfigCache();
  const cfg = await getOrCreateAppConfig();
  return NextResponse.json({
    autoRebootEnabled: cfg.autoRebootEnabled,
    autoRebootHours: normalizeAutoRebootClockHour(cfg.autoRebootHours),
    autoRebootMinute: cfg.autoRebootMinute,
    lastAutoRebootAt: cfg.lastAutoRebootAt?.toISOString() ?? null,
  });
}
