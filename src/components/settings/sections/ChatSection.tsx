"use client";

import { useState } from "react";
import {
  SettingsDropdown,
  SettingsRow,
  SettingsSectionBody,
  SettingsSectionHeader,
  SettingsSwitch,
} from "@/components/settings/SettingsPrimitives";
import type { useUserSettings } from "@/components/settings/useUserSettings";
import type { UserSettingsData } from "@/lib/user-settings-types";

export function ChatSection({
  data,
  models,
  patchOptimistic,
}: {
  data: UserSettingsData;
  models: string[];
  patchOptimistic: ReturnType<typeof useUserSettings>["patchOptimistic"];
}) {
  const [assistantName, setAssistantName] = useState(data.assistantName ?? "");
  const [aiInstructions, setAiInstructions] = useState(data.systemPrompt ?? "");
  return (
    <div className="settings-section motion-list">
      <SettingsSectionHeader title="Chat" />
      <SettingsSectionBody>
        <SettingsRow label="Assistant name" description="What the assistant is called in conversations.">
          <input
            value={assistantName}
            onChange={(e) => setAssistantName(e.target.value)}
            onBlur={() => {
              const v = assistantName.trim() || null;
              if (v !== (data.assistantName ?? null)) {
                void patchOptimistic("assistantName", v, { assistantName: v });
              }
            }}
            placeholder="Assistant"
            className="settings-field w-full px-3 py-2 text-sm sm:w-[18rem]"
          />
        </SettingsRow>
        <SettingsRow label="Response style">
          <SettingsDropdown
            value={data.responseStyle}
            options={[
              { value: "friendly", label: "Friendly" },
              { value: "direct", label: "Direct" },
              { value: "simple", label: "Simple" },
              { value: "professional", label: "Professional" },
            ]}
            ariaLabel="Response style"
            menuMinWidth={200}
            onChange={(v) => void patchOptimistic("responseStyle", v, { responseStyle: v })}
          />
        </SettingsRow>
        <SettingsRow label="Answer length">
          <SettingsDropdown
            value={data.answerLength}
            options={[
              { value: "short", label: "Short" },
              { value: "balanced", label: "Balanced" },
              { value: "detailed", label: "Detailed" },
            ]}
            ariaLabel="Answer length"
            onChange={(v) => void patchOptimistic("answerLength", v, { answerLength: v })}
          />
        </SettingsRow>
        <SettingsRow label="Explain level">
          <SettingsDropdown
            value={data.explainLevel}
            options={[
              { value: "simple", label: "Simple" },
              { value: "normal", label: "Normal" },
              { value: "advanced", label: "Advanced" },
            ]}
            ariaLabel="Explain level"
            onChange={(v) => void patchOptimistic("explainLevel", v, { explainLevel: v })}
          />
        </SettingsRow>
        <SettingsRow label="Creativity">
          <SettingsDropdown
            value={data.creativity}
            options={[
              { value: "precise", label: "Precise" },
              { value: "balanced", label: "Balanced" },
              { value: "creative", label: "Creative" },
            ]}
            ariaLabel="Creativity"
            onChange={(v) => void patchOptimistic("creativity", v, { creativity: v })}
          />
        </SettingsRow>
        <SettingsRow label="Ask follow-up questions">
          <SettingsDropdown
            value={data.askFollowUpQuestions}
            options={[
              { value: "often", label: "Often" },
              { value: "only_when_needed", label: "Only when needed" },
              { value: "rarely", label: "Rarely" },
            ]}
            ariaLabel="Ask follow-up questions"
            menuMinWidth={200}
            onChange={(v) => void patchOptimistic("askFollowUpQuestions", v, { askFollowUpQuestions: v })}
          />
        </SettingsRow>
        <SettingsRow label="Avoid technical words">
          <SettingsSwitch
            checked={data.avoidTechnicalWords}
            onClick={() => {
              const v = !data.avoidTechnicalWords;
              void patchOptimistic("avoidTechnicalWords", v, { avoidTechnicalWords: v });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Summarize long answers at the top">
          <SettingsSwitch
            checked={data.summarizeLongAnswers}
            onClick={() => {
              const v = !data.summarizeLongAnswers;
              void patchOptimistic("summarizeLongAnswers", v, { summarizeLongAnswers: v });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Auto-title chats">
          <SettingsSwitch
            checked={data.autoTitleChats}
            onClick={() => {
              const v = !data.autoTitleChats;
              void patchOptimistic("autoTitleChats", v, { autoTitleChats: v });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Suggested prompts" description="Show starter prompts on the new chat page.">
          <SettingsSwitch
            checked={data.suggestedPrompts}
            onClick={() => {
              const v = !data.suggestedPrompts;
              void patchOptimistic("suggestedPrompts", v, { suggestedPrompts: v });
            }}
          />
        </SettingsRow>
        <SettingsRow label="Default model">
          <SettingsDropdown
            value={data.defaultModel ?? ""}
            options={[{ value: "", label: "(none)" }, ...models.map((m) => ({ value: m, label: m }))]}
            ariaLabel="Default model"
            menuMinWidth={220}
            menuMaxHeight={320}
            onChange={(v) => void patchOptimistic("defaultModel", v || null, { defaultModel: v || null })}
          />
        </SettingsRow>
        <SettingsRow
          label="AI instructions"
          description="Extra instructions applied to your chats, together with any global prompt."
          align="start"
        >
          <textarea
            value={aiInstructions}
            onChange={(e) => setAiInstructions(e.target.value)}
            onBlur={() => {
              const v = aiInstructions.trim() || null;
              if (v !== (data.systemPrompt ?? null)) {
                void patchOptimistic("systemPrompt", v, { systemPrompt: v });
              }
            }}
            rows={4}
            placeholder="Optional instructions for the assistant"
            className="settings-field w-full resize-y px-3 py-2 text-sm sm:w-[26rem]"
          />
        </SettingsRow>
      </SettingsSectionBody>
    </div>
  );
}
