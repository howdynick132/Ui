"use client";

import { useEffect, useId, useState } from "react";

type Props = {
  open: boolean;
  onCancel: () => void;
  onCreate: (payload: { name: string; description: string }) => void | Promise<void>;
};

export function CreateProjectModal({ open, onCancel, onCreate }: Props) {
  const nameId = useId();
  const descId = useId();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setDescription("");
    setError(null);
    setBusy(false);
  }, [open]);

  if (!open) return null;

  async function submit() {
    const n = name.trim();
    const d = description.trim();
    if (!n) {
      setError("Enter a project name.");
      return;
    }
    if (!d) {
      setError("Add a short description so you can tell projects apart on the dashboard.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await Promise.resolve(onCreate({ name: n, description: d }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[5000] flex items-center justify-center bg-[var(--overlay)] p-4 [animation:fade-in_150ms_ease-out]"
      role="presentation"
      onClick={() => !busy && onCancel()}
    >
      <div
        className="w-full max-w-lg settings-modal-shell p-6 shadow-2xl [animation:scale-in_220ms_cubic-bezier(0.16,1,0.3,1)]"
        role="dialog"
        aria-modal
        aria-labelledby="create-project-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2
          id="create-project-title"
          className="text-lg font-semibold text-[var(--foreground)]"
        >
          New project
        </h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Name it, describe what it&apos;s for, then add AI instructions on the next screen.
        </p>

        <div className="mt-6 space-y-4">
          <div>
            <label htmlFor={nameId} className="mb-1.5 block text-xs font-medium text-[var(--muted)]">
              Name
            </label>
            <input
              id={nameId}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Q1 product launch"
              maxLength={200}
              disabled={busy}
              className="w-full rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] focus:border-[var(--foreground)]/25 focus:outline-none focus:ring-1 focus:ring-[var(--foreground)]/15"
            />
          </div>
          <div>
            <label htmlFor={descId} className="mb-1.5 block text-xs font-medium text-[var(--muted)]">
              Description
            </label>
            <textarea
              id={descId}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What this workspace is for—goals, scope, or who it’s for. Shown on your project cards."
              rows={4}
              maxLength={2000}
              disabled={busy}
              className="w-full resize-y rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] focus:border-[var(--foreground)]/25 focus:outline-none focus:ring-1 focus:ring-[var(--foreground)]/15"
            />
            <p className="mt-1 text-[11px] text-[var(--muted)]">All info can be changed later.</p>
          </div>
        </div>

        {error ? <p className="mt-4 text-sm text-[var(--warning-fg)]">{error}</p> : null}

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg px-4 py-2 text-sm text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit()}
            className="rounded-xl bg-[var(--foreground)] px-4 py-2 text-sm font-medium text-[var(--background)] hover:bg-[var(--accent-muted)] disabled:opacity-40"
          >
            {busy ? "Creating…" : "Create project"}
          </button>
        </div>
      </div>
    </div>
  );
}
