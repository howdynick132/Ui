"use client";

import { useEffect, useState } from "react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { ModalShell } from "@/components/ui/ModalShell";

export function UpdatePasswordModal({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (currentPassword: string, newPassword: string) => Promise<boolean>;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError(null);
    setBusy(false);
  }, [open]);

  async function handleSubmit() {
    setError(null);
    if (!currentPassword) {
      setError("Current password is required");
      return;
    }
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match");
      return;
    }
    setBusy(true);
    const ok = await onSubmit(currentPassword, newPassword);
    setBusy(false);
    if (ok) {
      onClose();
    } else {
      setError("Password update failed. Check your current password and try again.");
    }
  }

  return (
    <ModalShell
      open={open}
      onClose={() => !busy && onClose()}
      tier="nested"
      aria-labelledby="update-password-title"
      panelClassName="relative w-full max-w-md overflow-visible rounded-[var(--radius-modal)] border border-[var(--sidebar-border)] bg-[var(--modal-shell)] p-6 shadow-2xl"
    >
      <ModalCloseButton placement="floating" onClick={() => !busy && onClose()} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="update-password-title" className="text-lg font-semibold text-[var(--foreground)]">
            Update password
          </h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Enter your current password, then choose a new one.
          </p>
        </div>
        <ModalCloseButton placement="inline" onClick={() => !busy && onClose()} />
      </div>
      <div className="mt-5 flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-[var(--foreground)]">Current password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="settings-field w-full px-3 py-2 text-sm"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-[var(--foreground)]">New password</span>
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="settings-field w-full px-3 py-2 text-sm"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-[var(--foreground)]">Confirm new password</span>
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="settings-field w-full px-3 py-2 text-sm"
          />
        </label>
        {error ? <p className="text-sm text-[var(--error-fg)]">{error}</p> : null}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="settings-button settings-button-secondary"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !newPassword}
          onClick={() => void handleSubmit()}
          className="settings-button settings-button-primary"
        >
          {busy ? "Updating…" : "Update password"}
        </button>
      </div>
    </ModalShell>
  );
}
