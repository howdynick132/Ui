import type { ThemeName } from "@/lib/theme";

export type ResponseStyle = "friendly" | "direct" | "simple" | "professional";
export type AnswerLength = "short" | "balanced" | "detailed";
export type ExplainLevel = "simple" | "normal" | "advanced";
export type Creativity = "precise" | "balanced" | "creative";
export type AskFollowUp = "often" | "only_when_needed" | "rarely";
export type SearchResultsAmount = "few" | "normal" | "many";
export type TextSize = "small" | "normal" | "large";
export type ChatDensity = "comfortable" | "compact";
export type ThemePreference = ThemeName | "system";

export type UserSettingsData = {
  email: string;
  isAdmin: boolean;
  displayName: string | null;
  profilePictureUrl: string | null;
  defaultModel: string | null;
  theme: string | null;
  systemPrompt: string | null;
  memoryEnabled: boolean;
  webSearchAutonomy: boolean;
  webSearchFrequency: string;
  resolvedTheme: ThemeName;
  webSearchEnabled?: boolean;
  appVersion: string;
  timezone: string | null;
  confirmBeforeDeleteChats: boolean;
  assistantName: string | null;
  responseStyle: ResponseStyle;
  answerLength: AnswerLength;
  explainLevel: ExplainLevel;
  creativity: Creativity;
  askFollowUpQuestions: AskFollowUp;
  avoidTechnicalWords: boolean;
  summarizeLongAnswers: boolean;
  autoTitleChats: boolean;
  suggestedPrompts: boolean;
  memoryAutoSave: boolean;
  memoryAskBeforeSave: boolean;
  memoryShowWhenUsed: boolean;
  searchResultsAmount: SearchResultsAmount;
  showSourceLinks: boolean;
  textSize: TextSize;
  chatDensity: ChatDensity;
  soundEffects: boolean;
  notifyReplyFinished: boolean;
  notifyDownloadReady: boolean;
  notifyServerAttention: boolean;
};

export const USER_SETTINGS_SELECT = {
  id: true,
  email: true,
  isAdmin: true,
  displayName: true,
  profilePicturePath: true,
  defaultModel: true,
  theme: true,
  systemPrompt: true,
  memoryEnabled: true,
  webSearchAutonomy: true,
  webSearchFrequency: true,
  timezone: true,
  confirmBeforeDeleteChats: true,
  assistantName: true,
  responseStyle: true,
  answerLength: true,
  explainLevel: true,
  creativity: true,
  askFollowUpQuestions: true,
  avoidTechnicalWords: true,
  summarizeLongAnswers: true,
  autoTitleChats: true,
  suggestedPrompts: true,
  memoryAutoSave: true,
  memoryAskBeforeSave: true,
  memoryShowWhenUsed: true,
  searchResultsAmount: true,
  showSourceLinks: true,
  textSize: true,
  chatDensity: true,
  soundEffects: true,
  notifyReplyFinished: true,
  notifyDownloadReady: true,
  notifyServerAttention: true,
} as const;
