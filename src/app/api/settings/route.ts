import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getSessionUser, hashPassword, verifyPassword } from "@/lib/auth";
import { serializeUserSettings } from "@/lib/user-settings-serialize";
import { USER_SETTINGS_SELECT } from "@/lib/user-settings-types";

const themeSchema = z.enum(["light", "dark", "system"]);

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
  timezone: z.string().max(80).nullable().optional(),
  confirmBeforeDeleteChats: z.boolean().optional(),
  assistantName: z.string().max(100).nullable().optional(),
  responseStyle: z.enum(["friendly", "direct", "simple", "professional"]).optional(),
  answerLength: z.enum(["short", "balanced", "detailed"]).optional(),
  explainLevel: z.enum(["simple", "normal", "advanced"]).optional(),
  creativity: z.enum(["precise", "balanced", "creative"]).optional(),
  askFollowUpQuestions: z.enum(["often", "only_when_needed", "rarely"]).optional(),
  avoidTechnicalWords: z.boolean().optional(),
  summarizeLongAnswers: z.boolean().optional(),
  autoTitleChats: z.boolean().optional(),
  suggestedPrompts: z.boolean().optional(),
  memoryAutoSave: z.boolean().optional(),
  memoryAskBeforeSave: z.boolean().optional(),
  memoryShowWhenUsed: z.boolean().optional(),
  searchResultsAmount: z.enum(["few", "normal", "many"]).optional(),
  showSourceLinks: z.boolean().optional(),
  textSize: z.enum(["small", "normal", "large"]).optional(),
  chatDensity: z.enum(["comfortable", "compact"]).optional(),
  soundEffects: z.boolean().optional(),
  notifyReplyFinished: z.boolean().optional(),
  notifyDownloadReady: z.boolean().optional(),
  notifyServerAttention: z.boolean().optional(),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const fresh = await prisma.user.findUnique({
    where: { id: user.id },
    select: USER_SETTINGS_SELECT,
  });
  if (!fresh) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json(await serializeUserSettings(fresh));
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

  const updates: Record<string, unknown> = {};

  if (data.displayName !== undefined) {
    updates.displayName = data.displayName === null ? null : data.displayName.trim() || null;
  }
  if (data.defaultModel !== undefined) {
    updates.defaultModel = data.defaultModel === null ? null : data.defaultModel.trim() || null;
  }
  if (data.theme !== undefined) updates.theme = data.theme === null ? null : data.theme;
  if (data.systemPrompt !== undefined) {
    updates.systemPrompt = data.systemPrompt === null ? null : data.systemPrompt.trim() || null;
  }
  if (data.memoryEnabled !== undefined) updates.memoryEnabled = data.memoryEnabled;
  if (data.webSearchAutonomy !== undefined) updates.webSearchAutonomy = data.webSearchAutonomy;
  if (data.webSearchFrequency !== undefined) updates.webSearchFrequency = data.webSearchFrequency;
  if (data.timezone !== undefined) {
    updates.timezone = data.timezone === null ? null : data.timezone.trim() || null;
  }
  if (data.confirmBeforeDeleteChats !== undefined) {
    updates.confirmBeforeDeleteChats = data.confirmBeforeDeleteChats;
  }
  if (data.assistantName !== undefined) {
    updates.assistantName = data.assistantName === null ? null : data.assistantName.trim() || null;
  }
  if (data.responseStyle !== undefined) updates.responseStyle = data.responseStyle;
  if (data.answerLength !== undefined) updates.answerLength = data.answerLength;
  if (data.explainLevel !== undefined) updates.explainLevel = data.explainLevel;
  if (data.creativity !== undefined) updates.creativity = data.creativity;
  if (data.askFollowUpQuestions !== undefined) updates.askFollowUpQuestions = data.askFollowUpQuestions;
  if (data.avoidTechnicalWords !== undefined) updates.avoidTechnicalWords = data.avoidTechnicalWords;
  if (data.summarizeLongAnswers !== undefined) updates.summarizeLongAnswers = data.summarizeLongAnswers;
  if (data.autoTitleChats !== undefined) updates.autoTitleChats = data.autoTitleChats;
  if (data.suggestedPrompts !== undefined) updates.suggestedPrompts = data.suggestedPrompts;
  if (data.memoryAutoSave !== undefined) updates.memoryAutoSave = data.memoryAutoSave;
  if (data.memoryAskBeforeSave !== undefined) updates.memoryAskBeforeSave = data.memoryAskBeforeSave;
  if (data.memoryShowWhenUsed !== undefined) updates.memoryShowWhenUsed = data.memoryShowWhenUsed;
  if (data.searchResultsAmount !== undefined) updates.searchResultsAmount = data.searchResultsAmount;
  if (data.showSourceLinks !== undefined) updates.showSourceLinks = data.showSourceLinks;
  if (data.textSize !== undefined) updates.textSize = data.textSize;
  if (data.chatDensity !== undefined) updates.chatDensity = data.chatDensity;
  if (data.soundEffects !== undefined) updates.soundEffects = data.soundEffects;
  if (data.notifyReplyFinished !== undefined) updates.notifyReplyFinished = data.notifyReplyFinished;
  if (data.notifyDownloadReady !== undefined) updates.notifyDownloadReady = data.notifyDownloadReady;
  if (data.notifyServerAttention !== undefined) updates.notifyServerAttention = data.notifyServerAttention;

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

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: updates,
    select: USER_SETTINGS_SELECT,
  });

  return NextResponse.json({ ok: true, ...(await serializeUserSettings(updated)) });
}
