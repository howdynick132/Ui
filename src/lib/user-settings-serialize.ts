import { avatarPublicUrl } from "@/lib/avatar-storage";
import type { USER_SETTINGS_SELECT } from "@/lib/user-settings-types";
import { getOrCreateAppConfig } from "@/lib/app-config";
import { resolveEffectiveTheme } from "@/lib/theme";
import type {
  AnswerLength,
  AskFollowUp,
  ChatDensity,
  Creativity,
  ExplainLevel,
  ResponseStyle,
  SearchResultsAmount,
  TextSize,
  UserSettingsData,
} from "@/lib/user-settings-types";

const APP_VERSION = process.env.npm_package_version ?? "0.1.0";

function enumOr<T extends string>(raw: string | null | undefined, allowed: readonly T[], fallback: T): T {
  if (raw && (allowed as readonly string[]).includes(raw)) return raw as T;
  return fallback;
}

export async function serializeUserSettings(
  user: Pick<import("@prisma/client").User, keyof typeof USER_SETTINGS_SELECT>
): Promise<UserSettingsData> {
  const appCfg = await getOrCreateAppConfig();
  const resolvedTheme = resolveEffectiveTheme(user.theme, appCfg.defaultTheme);

  return {
    email: user.email,
    isAdmin: user.isAdmin,
    displayName: user.displayName,
    profilePictureUrl: user.profilePicturePath
      ? `${avatarPublicUrl(user.id)}?v=${encodeURIComponent(user.profilePicturePath)}`
      : null,
    defaultModel: user.defaultModel,
    theme: user.theme,
    systemPrompt: user.systemPrompt,
    memoryEnabled: user.memoryEnabled,
    webSearchAutonomy: user.webSearchAutonomy,
    webSearchFrequency: user.webSearchFrequency,
    resolvedTheme,
    webSearchEnabled: appCfg.webSearchEnabled,
    appVersion: APP_VERSION,
    timezone: user.timezone,
    confirmBeforeDeleteChats: user.confirmBeforeDeleteChats,
    assistantName: user.assistantName,
    responseStyle: enumOr(user.responseStyle, ["friendly", "direct", "simple", "professional"], "friendly"),
    answerLength: enumOr(user.answerLength, ["short", "balanced", "detailed"], "balanced"),
    explainLevel: enumOr(user.explainLevel, ["simple", "normal", "advanced"], "normal"),
    creativity: enumOr(user.creativity, ["precise", "balanced", "creative"], "balanced"),
    askFollowUpQuestions: enumOr(
      user.askFollowUpQuestions,
      ["often", "only_when_needed", "rarely"],
      "only_when_needed"
    ),
    avoidTechnicalWords: user.avoidTechnicalWords,
    summarizeLongAnswers: user.summarizeLongAnswers,
    autoTitleChats: user.autoTitleChats,
    suggestedPrompts: user.suggestedPrompts,
    memoryAutoSave: user.memoryAutoSave,
    memoryAskBeforeSave: user.memoryAskBeforeSave,
    memoryShowWhenUsed: user.memoryShowWhenUsed,
    searchResultsAmount: enumOr(user.searchResultsAmount, ["few", "normal", "many"], "normal"),
    showSourceLinks: user.showSourceLinks,
    textSize: enumOr(user.textSize, ["small", "normal", "large"], "normal"),
    chatDensity: enumOr(user.chatDensity, ["comfortable", "compact"], "comfortable"),
    soundEffects: user.soundEffects,
    notifyReplyFinished: user.notifyReplyFinished,
    notifyDownloadReady: user.notifyDownloadReady,
    notifyServerAttention: user.notifyServerAttention,
  };
}
