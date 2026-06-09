import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getOrCreateAppConfig } from "@/lib/app-config";
import { getSessionUser, hashPassword, verifyPassword } from "@/lib/auth";
import { resolveEffectiveTheme } from "@/lib/theme";

const themeSchema = z.enum(["light", "dark"]);

const patchSchema = z.object({
  displayName: z.string().max(100).nullable().optional(),
  defaultModel: z.string().max(200).nullable().optional(),
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: z.string().min(8).max(128).optional(),
  theme: themeSchema.nullable().optional(),
  systemPrompt: z.string().max(50_000).nullable().optional(),
  memoryEnabled: z.boolean().optional(),
  webSearchAutonomy: z.boolean().optional(),
  webSearchFrequency: z.enum(["less", "normal", "often"]).optional(),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const fresh = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      email: true,
      displayName: true,
      defaultModel: true,
      theme: true,
      systemPrompt: true,
      memoryEnabled: true,
      webSearchAutonomy: true,
      webSearchFrequency: true,
    },
  });
  if (!fresh) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const appCfg = await getOrCreateAppConfig();
  const resolvedTheme = resolveEffectiveTheme(fresh.theme, appCfg.defaultTheme);

  return NextResponse.json({
    email: fresh.email,
    displayName: fresh.displayName,
    defaultModel: fresh.defaultModel,
    theme: fresh.theme,
    systemPrompt: fresh.systemPrompt,
    memoryEnabled: fresh.memoryEnabled,
    webSearchAutonomy: fresh.webSearchAutonomy,
    webSearchFrequency: fresh.webSearchFrequency,
    resolvedTheme,
    webSearchEnabled: appCfg.webSearchEnabled,
  });
}

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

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

  const data = parsed.data;
  if (data.newPassword && !data.currentPassword) {
    return NextResponse.json({ error: "Current password required" }, { status: 400 });
  }

  const updates: {
    displayName?: string | null;
    defaultModel?: string | null;
    passwordHash?: string;
    theme?: string | null;
    systemPrompt?: string | null;
    memoryEnabled?: boolean;
    webSearchAutonomy?: boolean;
    webSearchFrequency?: string;
  } = {};

  if (data.displayName !== undefined) {
    updates.displayName = data.displayName === null ? null : data.displayName.trim() || null;
  }
  if (data.defaultModel !== undefined) {
    updates.defaultModel =
      data.defaultModel === null ? null : data.defaultModel.trim() || null;
  }

  if (data.theme !== undefined) {
    updates.theme = data.theme === null ? null : data.theme;
  }
  if (data.systemPrompt !== undefined) {
    updates.systemPrompt =
      data.systemPrompt === null ? null : data.systemPrompt.trim() || null;
  }
  if (data.memoryEnabled !== undefined) {
    updates.memoryEnabled = data.memoryEnabled;
  }
  if (data.webSearchAutonomy !== undefined) {
    updates.webSearchAutonomy = data.webSearchAutonomy;
  }
  if (data.webSearchFrequency !== undefined) {
    updates.webSearchFrequency = data.webSearchFrequency;
  }

  if (data.newPassword) {
    const full = await prisma.user.findUnique({ where: { id: user.id } });
    if (!full) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!data.currentPassword || !verifyPassword(data.currentPassword, full.passwordHash)) {
      return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });
    }
    updates.passwordHash = hashPassword(data.newPassword);
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No changes" }, { status: 400 });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: updates,
  });

  const updated = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      email: true,
      displayName: true,
      defaultModel: true,
      theme: true,
      systemPrompt: true,
      memoryEnabled: true,
      webSearchAutonomy: true,
      webSearchFrequency: true,
    },
  });

  const appCfg = await getOrCreateAppConfig();
  const resolvedTheme = resolveEffectiveTheme(updated!.theme, appCfg.defaultTheme);

  return NextResponse.json({
    ok: true,
    email: updated!.email,
    displayName: updated!.displayName,
    defaultModel: updated!.defaultModel,
    theme: updated!.theme,
    systemPrompt: updated!.systemPrompt,
    memoryEnabled: updated!.memoryEnabled,
    webSearchAutonomy: updated!.webSearchAutonomy,
    webSearchFrequency: updated!.webSearchFrequency,
    resolvedTheme,
  });
}
