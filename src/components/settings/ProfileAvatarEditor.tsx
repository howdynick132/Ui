"use client";

import { useRef, useState } from "react";
import { RadixIcon } from "@/components/ui/RadixIcon";
import { UserAvatar } from "@/components/UserAvatar";
import { readResponseJson } from "@/lib/read-response-json";
import type { UserSettingsData } from "@/lib/user-settings-types";

export function ProfileAvatarEditor({
  userId,
  email,
  displayName,
  profilePictureUrl,
  onUpdated,
  layout = "inline",
}: {
  userId: string;
  email: string;
  displayName: string | null;
  profilePictureUrl: string | null;
  onUpdated: (data: UserSettingsData) => void;
  layout?: "inline" | "hero";
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await fetch("/api/settings/avatar", { method: "POST", body: form });
      const j = await readResponseJson(r, {} as UserSettingsData & { error?: string });
      if (!r.ok) {
        setError(j.error ?? "Upload failed");
        return;
      }
      onUpdated(j);
    } catch {
      setError("Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/settings/avatar", { method: "DELETE" });
      const j = await readResponseJson(r, {} as UserSettingsData & { error?: string });
      if (!r.ok) {
        setError(j.error ?? "Remove failed");
        return;
      }
      onUpdated(j);
    } catch {
      setError("Remove failed");
    } finally {
      setBusy(false);
    }
  }

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept="image/jpeg,image/png,image/webp"
      className="hidden"
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) void upload(f);
        e.target.value = "";
      }}
    />
  );

  if (layout === "hero") {
    return (
      <div className="account-profile-hero">
        <UserAvatar
          userId={userId}
          email={email}
          displayName={displayName}
          profilePictureUrl={profilePictureUrl}
          className="ui-avatar h-24 w-24 text-2xl font-semibold sm:h-28 sm:w-28 sm:text-3xl"
        />
        {fileInput}
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="settings-button settings-button-secondary mt-4 inline-flex items-center gap-2"
        >
          <RadixIcon name="upload" className="h-4 w-4" />
          Upload
        </button>
        {profilePictureUrl ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void remove()}
            className="mt-2 text-xs font-medium text-[var(--muted)] transition hover:text-[var(--foreground)]"
          >
            Remove photo
          </button>
        ) : null}
        {error ? <p className="mt-2 text-xs text-[var(--error-fg)]">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center">
      <UserAvatar
        userId={userId}
        email={email}
        displayName={displayName}
        profilePictureUrl={profilePictureUrl}
        className="ui-avatar h-14 w-14 text-base font-semibold"
      />
      <div className="flex flex-wrap justify-end gap-2">
        {fileInput}
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="settings-button settings-button-secondary inline-flex items-center gap-2"
        >
          <RadixIcon name="upload" className="h-4 w-4" />
          Upload
        </button>
        {profilePictureUrl ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void remove()}
            className="settings-button settings-button-secondary inline-flex items-center gap-2"
          >
            <RadixIcon name="trash" className="h-4 w-4" />
            Remove
          </button>
        ) : null}
      </div>
      {error ? <p className="w-full text-right text-xs text-[var(--error-fg)]">{error}</p> : null}
    </div>
  );
}
