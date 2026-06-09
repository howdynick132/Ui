"use client";

import { useEffect, useId, useState } from "react";
import { ConfirmModal } from "@/components/UiModal";

export type EditProjectRow = {
  id: string;
  name: string;
  description: string;
  chatCount: number;
};

type Props = {
  open: boolean;
  project: EditProjectRow | null;
  onClose: () => void;
  onSaved: () => void;
};

export function EditProjectModal({ open, project, onClose, onSaved }: Props) {
  const nameId = useId();
  const descId = useId();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    if (!open || !project) return;
    setName(project.name);
    setDescription(project.description ?? "");
    setError(null);
    setBusy(false);
    setDeleteOpen(false);
  }, [open, project]);

  async function save() {
    if (!project) return;
    const n = name.trim();
    if (!n) {
      setError("Enter a project name.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const r = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: n,
          description: description.trim(),
        }),
      });
      if (!r.ok) {
        setError("Could not save changes.");
        return;
      }
      onSaved();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {open && project ? (
        <div
          className="fixed inset-0 z-[5000] flex items-center justify-center bg-[var(--overlay)] p-4 [animation:fade-in_150ms_ease-out]"
          role="presentation"
          onClick={() => !busy && !deleteOpen && onClose()}
        >
          <div
            className="w-full max-w-lg settings-modal-shell p-6 shadow-2xl [animation:scale-in_220ms_cubic-bezier(0.16,1,0.3,1)]"
            role="dialog"
            aria-modal
            aria-labelledby="edit-project-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="edit-project-title"
              className="text-lg font-semibold text-[var(--foreground)]"
            >
              Edit project
            </h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Update the name and description. AI instructions are still on the project page.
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
                  rows={4}
                  maxLength={2000}
                  disabled={busy}
                  className="w-full resize-y rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] focus:border-[var(--foreground)]/25 focus:outline-none focus:ring-1 focus:ring-[var(--foreground)]/15"
                />
              </div>
            </div>

            {error ? <p className="mt-4 text-sm text-[var(--warning-fg)]">{error}</p> : null}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--sidebar-border)] pt-5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteOpen(true)}
                className="rounded-lg px-3 py-2 text-sm text-[var(--error-fg)] hover:bg-[var(--destructive-bg)] disabled:opacity-40"
              >
                Delete project…
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onClose}
                  className="rounded-lg px-4 py-2 text-sm text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void save()}
                  className="rounded-xl bg-[var(--foreground)] px-4 py-2 text-sm font-medium text-[var(--background)] hover:bg-[var(--accent-muted)] disabled:opacity-40"
                >
                  {busy ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmModal
        open={deleteOpen && !!project}
        title="Delete project"
        message={
          project
            ? `Delete “${project.name}” and all ${project.chatCount} chat(s)? This cannot be undone.`
            : ""
        }
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteOpen(false)}
        onConfirm={async () => {
          if (!project) return;
          const id = project.id;
          setDeleteOpen(false);
          setBusy(true);
          try {
            await fetch(`/api/projects/${id}`, { method: "DELETE" });
            onSaved();
            onClose();
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}
