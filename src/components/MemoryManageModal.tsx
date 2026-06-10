"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmModal } from "@/components/UiModal";
import { IconSearch } from "@/components/settings-icons";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";

type MemoryRow = { id: string; content: string; createdAt: string };

export function MemoryManageModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [memories, setMemories] = useState<MemoryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addText, setAddText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams();
      if (query.trim()) q.set("q", query.trim());
      const r = await fetch(`/api/memories?${q.toString()}`);
      const d = (await r.json()) as { memories?: MemoryRow[] };
      setMemories(d.memories ?? []);
    } catch {
      setMemories([]);
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setEditText("");
      setAddOpen(false);
      setAddText("");
      setClearConfirmOpen(false);
      return;
    }
    void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        if (addOpen) setAddOpen(false);
        else if (editingId) {
          setEditingId(null);
          setEditText("");
        } else onClose();
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, onClose, addOpen, editingId]);

  const filteredCount = useMemo(() => memories.length, [memories]);

  async function clearAll() {
    await fetch("/api/memories", { method: "DELETE" });
    setClearConfirmOpen(false);
    void load();
  }

  async function addMemory() {
    const t = addText.trim();
    if (!t) return;
    await fetch("/api/memories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: t }),
    });
    setAddText("");
    setAddOpen(false);
    void load();
  }

  async function removeOne(id: string) {
    await fetch(`/api/memories/${id}`, { method: "DELETE" });
    if (editingId === id) {
      setEditingId(null);
      setEditText("");
    }
    void load();
  }

  function startEdit(m: MemoryRow) {
    setEditingId(m.id);
    setEditText(m.content);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditText("");
  }

  async function saveEdit() {
    const id = editingId;
    const t = editText.trim();
    if (!id || !t) return;
    const r = await fetch(`/api/memories/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: t }),
    });
    if (!r.ok) return;
    cancelEdit();
    void load();
  }

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[3200] flex items-center justify-center bg-[var(--overlay)] p-4 backdrop-blur-[2px]"
      role="presentation"
      onClick={() => {
        if (addOpen) setAddOpen(false);
        else if (editingId) cancelEdit();
        else onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal
        aria-label="Memory"
        className="relative flex max-h-[min(560px,85vh)] w-full max-w-lg flex-col overflow-visible rounded-2xl border border-[var(--sidebar-border)] bg-[var(--inset)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <ModalCloseButton placement="floating" onClick={onClose} />
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-[var(--sidebar-border)] px-5 py-4">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="text-lg font-semibold text-[var(--foreground)]">Memory</h2>
            <span className="text-sm text-[var(--muted)]">{filteredCount}</span>
          </div>
          <ModalCloseButton placement="inline" onClick={onClose} />
        </div>

        <div className="flex items-center gap-2 border-b border-[var(--sidebar-border)] px-4 py-3">
          <IconSearch className="h-4 w-4 shrink-0 text-[var(--muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Memories"
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] outline-none"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
          {loading ? (
            <p className="text-center text-sm text-[var(--muted)]">Loading…</p>
          ) : memories.length === 0 ? (
            <p className="text-center text-sm text-[var(--muted)]">
              Memories accessible by LLMs will be shown here.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {memories.map((m) => (
                <li
                  key={m.id}
                  className="rounded-xl border border-[var(--sidebar-border)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--foreground)]"
                >
                  {editingId === m.id ? (
                    <>
                      <textarea
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        rows={4}
                        className="w-full resize-y rounded-lg border border-[var(--sidebar-border)] bg-[var(--background)] px-2.5 py-2 text-sm text-[var(--foreground)] outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                        autoFocus
                      />
                      <div className="mt-2 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="text-xs text-[var(--muted)] hover:text-[var(--foreground)]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void saveEdit()}
                          disabled={!editText.trim()}
                          className="text-xs font-medium text-[var(--foreground)] hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Save
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="whitespace-pre-wrap break-words">{m.content}</p>
                      <div className="mt-2 flex justify-end gap-3">
                        <button
                          type="button"
                          onClick={() => startEdit(m)}
                          className="text-xs text-[var(--muted)] hover:text-[var(--foreground)]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeOne(m.id)}
                          className="text-xs text-[var(--muted)] hover:text-[var(--error-fg)]"
                        >
                          Remove
                        </button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--sidebar-border)] px-4 py-4">
          <button
            type="button"
            onClick={() => setClearConfirmOpen(true)}
            disabled={memories.length === 0 || loading}
            className="text-sm text-[var(--muted)] hover:text-[var(--foreground)] disabled:opacity-40"
          >
            Clear memory
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="rounded-full border border-[var(--sidebar-border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
          >
            Add Memory
          </button>
        </div>
        </div>

      <ConfirmModal
        open={clearConfirmOpen}
        title="Clear memory"
        message="Clear all saved memories? This cannot be undone."
        confirmLabel="Clear"
        danger
        onCancel={() => setClearConfirmOpen(false)}
        onConfirm={() => clearAll()}
      />

      {addOpen ? (
        <div
          className="fixed inset-0 z-[3300] flex items-center justify-center bg-[var(--overlay)] p-4"
          role="presentation"
          onClick={() => setAddOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[var(--sidebar-border)] bg-[var(--modal-shell)] p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[var(--foreground)]">Add memory</h3>
            <textarea
              value={addText}
              onChange={(e) => setAddText(e.target.value)}
              rows={4}
              className="mt-3 w-full resize-y rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
              placeholder="Enter a memory…"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="rounded-full bg-[var(--surface-hover)] px-4 py-2 text-sm text-[var(--foreground)] ring-1 ring-[var(--sidebar-border)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void addMemory()}
                className="rounded-full bg-[var(--foreground)] px-4 py-2 text-sm font-semibold text-[var(--background)]"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}
      </div>
    </div>,
    document.body
  );
}
