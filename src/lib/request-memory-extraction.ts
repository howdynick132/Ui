import type { UserSettingsData } from "@/lib/user-settings-types";

export async function requestMemoryExtractionAfterReply(opts: {
  chatId: string;
  assistantMessageId: string;
  model?: string;
  settings: UserSettingsData | null | undefined;
  onProposal: (content: string) => void;
  onSaved?: () => void;
  onComplete?: () => void;
}): Promise<void> {
  const { chatId, assistantMessageId, model, settings, onProposal, onSaved, onComplete } = opts;
  if (!settings?.memoryEnabled || !settings.memoryAutoSave) {
    onComplete?.();
    return;
  }
  if (!assistantMessageId.trim()) {
    onComplete?.();
    return;
  }

  try {
    const res = await fetch("/api/memories/extract-proposal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chatId,
        assistantMessageId,
        ...(model?.trim() ? { model: model.trim() } : {}),
      }),
    });
    if (!res.ok) {
      onComplete?.();
      return;
    }
    const data = (await res.json()) as { candidate?: string | null; saved?: boolean };
    const candidate = typeof data.candidate === "string" ? data.candidate.trim() : "";
    if (!candidate) {
      onComplete?.();
      return;
    }
    if (settings.memoryAskBeforeSave && !data.saved) {
      onProposal(candidate);
      return;
    }
    if (data.saved) {
      onSaved?.();
      return;
    }
    onComplete?.();
  } catch {
    onComplete?.();
  }
}
