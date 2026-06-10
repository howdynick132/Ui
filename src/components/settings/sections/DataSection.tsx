"use client";

import { useState } from "react";
import { ConfirmModal } from "@/components/UiModal";
import {
  SettingsDangerButton,
  SettingsRow,
  SettingsSectionBody,
  SettingsSectionHeader,
} from "@/components/settings/SettingsPrimitives";

export function DataSection() {
  const [clearOpen, setClearOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function exportData() {
    setMessage(null);
    try {
      const r = await fetch("/api/user/export");
      if (!r.ok) {
        setMessage("Export failed");
        return;
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "local-chat-export.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setMessage("Export failed");
    }
  }

  return (
    <div className="settings-section motion-list">
      <SettingsSectionHeader title="Data" />
      <SettingsSectionBody>
        <SettingsRow
          label="Clear all chats"
          description="Permanently delete every chat and message for your account."
          align="start"
        >
          <SettingsDangerButton onClick={() => setClearOpen(true)}>Clear all chats</SettingsDangerButton>
        </SettingsRow>
        <SettingsRow
          label="Export my data"
          description="Download a JSON file with your profile, settings, chats, and memories."
        >
          <button type="button" onClick={() => void exportData()} className="settings-button settings-button-secondary">
            Export
          </button>
        </SettingsRow>
        {message ? (
          <p className="pt-2 text-sm text-[var(--error-fg)]">{message}</p>
        ) : null}
      </SettingsSectionBody>
      <ConfirmModal
        open={clearOpen}
        title="Clear all chats"
        message="Delete every chat and message? This cannot be undone."
        confirmLabel="Clear all"
        danger
        onCancel={() => setClearOpen(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            const r = await fetch("/api/chats", { method: "DELETE" });
            if (r.ok) {
              setClearOpen(false);
              setMessage("All chats cleared.");
              window.location.href = "/chat";
            } else {
              setMessage("Could not clear chats");
            }
          } finally {
            setBusy(false);
          }
        }}
      />
      {busy ? null : null}
    </div>
  );
}
