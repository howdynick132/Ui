"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { EditProjectModal } from "@/components/projects/EditProjectModal";
import { ProjectWorkspaceComposer } from "@/components/projects/ProjectWorkspaceComposer";
import { ProjectsTopBar } from "@/components/projects/ProjectsTopBar";
import { DropdownMenu } from "@/components/ui/DropdownMenu";
import { ProjectDetailSkeleton } from "@/components/ui/Skeleton";
import { ConfirmModal, PromptModal } from "@/components/UiModal";
import { useUserSettingsContext } from "@/contexts/user-settings-context";
import type { ChatListItem } from "@/lib/chat-time-sections";
import { relativeSidebarTime } from "@/lib/chat-time-sections";

type ProjectDetail = {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  createdAt: string;
  updatedAt: string;
  chatCount: number;
};

function MoreVerticalIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden
    >
      <circle cx="12" cy="5" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="12" cy="19" r="1.5" />
    </svg>
  );
}

function AutoGrowInstructionsTextarea({
  value,
  onChange,
  disabled,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const max = Math.min(440, typeof window !== "undefined" ? window.innerHeight * 0.5 : 440);
    // Collapse first so scrollHeight reflects only the current text (not a default multi-row box).
    el.style.height = "0";
    el.style.overflow = "hidden";
    const minOneLine = 38;
    const next = Math.min(Math.max(el.scrollHeight, minOneLine), max);
    el.style.height = `${next}px`;
    el.style.overflow = next >= max ? "auto" : "hidden";
  }, [value]);

  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      placeholder={placeholder}
      rows={1}
      className="w-full resize-none rounded-lg border border-[var(--sidebar-border)] bg-[var(--inset)] px-2.5 py-2 text-sm leading-snug text-[var(--foreground)] placeholder:text-[var(--muted)] focus:border-[var(--foreground)]/25 focus:outline-none focus:ring-1 focus:ring-[var(--foreground)]/15 disabled:opacity-50"
    />
  );
}

export default function ProjectOverviewPage() {
  const router = useRouter();
  const params = useParams();
  const projectId = typeof params.projectId === "string" ? params.projectId : "";
  const latestProjectIdRef = useRef(projectId);
  latestProjectIdRef.current = projectId;

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [chats, setChats] = useState<ChatListItem[]>([]);
  const [promptDraft, setPromptDraft] = useState("");
  const [promptDirty, setPromptDirty] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** False once the current `projectId` has finished its first project fetch (success or error). */
  const [projectLoading, setProjectLoading] = useState(true);
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteProjectOpen, setDeleteProjectOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [activityMenuChatId, setActivityMenuChatId] = useState<string | null>(null);
  const [renameChatTarget, setRenameChatTarget] = useState<{ id: string; title: string } | null>(
    null,
  );
  const [deleteChatTarget, setDeleteChatTarget] = useState<{ id: string; title: string } | null>(
    null,
  );
  const settingsCtx = useUserSettingsContext();

  const loadProject = useCallback(async () => {
    const cid = projectId;
    if (!cid) return;
    setLoadError(null);
    try {
      const r = await fetch(`/api/projects/${cid}`);
      if (latestProjectIdRef.current !== cid) return;
      if (r.status === 404) {
        setProject(null);
        setLoadError("Project not found.");
        return;
      }
      if (!r.ok) {
        setLoadError("Could not load project.");
        return;
      }
      const d = (await r.json()) as { project?: ProjectDetail };
      if (latestProjectIdRef.current !== cid) return;
      const p = d.project;
      if (!p) {
        setLoadError("Could not load project.");
        return;
      }
      setProject(p);
      setPromptDraft(p.systemPrompt);
      setPromptDirty(false);
    } catch {
      if (latestProjectIdRef.current === cid) {
        setLoadError("Could not load project.");
      }
    } finally {
      if (latestProjectIdRef.current === cid) {
        setProjectLoading(false);
      }
    }
  }, [projectId]);

  const loadChats = useCallback(async () => {
    if (!projectId) return;
    try {
      const r = await fetch(`/api/chats?projectId=${encodeURIComponent(projectId)}`);
      if (!r.ok) return;
      const d = (await r.json()) as { chats?: ChatListItem[] };
      const list = [...(d.chats ?? [])];
      list.sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
      setChats(list);
    } catch {
      /* ignore */
    }
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    setProjectLoading(true);
    setProject(null);
    setLoadError(null);
  }, [projectId]);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  useEffect(() => {
    void loadChats();
  }, [loadChats]);

  useEffect(() => {
    function onRefresh() {
      void loadChats();
    }
    window.addEventListener("chats:refresh", onRefresh);
    return () => window.removeEventListener("chats:refresh", onRefresh);
  }, [loadChats]);

  useEffect(() => {
    if (!menuOpen) return;
    function onDoc(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!activityMenuChatId) return;
    function onDoc(e: MouseEvent) {
      const wrap = document.querySelector(`[data-chat-activity-menu="${activityMenuChatId}"]`);
      if (wrap?.contains(e.target as Node)) return;
      setActivityMenuChatId(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setActivityMenuChatId(null);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [activityMenuChatId]);

  const renameChatTitle = useCallback(async (chatId: string, title: string) => {
    const t = title.trim();
    if (!t) return;
    const r = await fetch(`/api/chats/${chatId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: t }),
    });
    if (!r.ok) return;
    window.dispatchEvent(new Event("chats:refresh"));
    void loadChats();
  }, [loadChats]);

  async function deleteChatConfirmed(target?: { id: string; title: string } | null) {
    const t = target ?? deleteChatTarget;
    if (!t) return;
    const id = t.id;
    const r = await fetch(`/api/chats/${id}`, { method: "DELETE" });
    if (r.ok) {
      window.dispatchEvent(new Event("chats:refresh"));
      void loadChats();
      void loadProject();
    }
  }

  async function savePrompt() {
    if (!projectId || !project) return;
    setSavingPrompt(true);
    try {
      const r = await fetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ systemPrompt: promptDraft }),
      });
      if (!r.ok) return;
      const d = (await r.json()) as { project?: ProjectDetail };
      if (d.project) {
        setProject(d.project);
        setPromptDraft(d.project.systemPrompt);
        setPromptDirty(false);
      }
    } finally {
      setSavingPrompt(false);
    }
  }

  if (!projectId) {
    return (
      <div className="flex h-full flex-col bg-[var(--background)]">
        <ProjectsTopBar title="Project" backHref="/projects" backLabel="All projects" />
        <p className="p-8 text-center text-sm text-[var(--muted)]">Invalid project.</p>
      </div>
    );
  }

  if (projectLoading) {
    return (
      <div className="flex h-full flex-col bg-[var(--background)]">
        <ProjectsTopBar title="Project" backHref="/projects" backLabel="All projects" />
        <ProjectDetailSkeleton />
      </div>
    );
  }

  if (loadError || !project) {
    return (
      <div className="flex h-full flex-col bg-[var(--background)]">
        <ProjectsTopBar title="Project" backHref="/projects" backLabel="All projects" />
        <p className="p-8 text-center text-sm text-[var(--error-fg)]">{loadError}</p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--background)]">
      <ProjectsTopBar backHref="/projects" backLabel="All projects" />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 lg:flex-row lg:items-start lg:gap-9 lg:px-6 lg:py-9">
          <div className="min-w-0 flex-1">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
              <div className="min-w-0 flex-1">
                <h2 className="page-display-title">{project.name}</h2>
                {project.description.trim() ? (
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-[var(--muted)]">
                    {project.description}
                  </p>
                ) : null}
              </div>
              <div className="relative shrink-0 self-start" ref={menuRef}>
                <button
                  type="button"
                  aria-label="Project menu"
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  onClick={() => setMenuOpen((o) => !o)}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-transparent text-[var(--muted)] transition hover:border-[var(--sidebar-border)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                >
                  <MoreVerticalIcon />
                </button>
                {menuOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 z-40 mt-1 min-w-[11rem] rounded-xl border border-[var(--sidebar-border)] bg-[var(--surface)] py-1 shadow-lg"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full items-center px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                      onClick={() => {
                        setMenuOpen(false);
                        setEditOpen(true);
                      }}
                    >
                      Edit project
                    </button>
                    <div className="mx-2 h-px bg-[var(--sidebar-border)]" aria-hidden />
                    <button
                      type="button"
                      role="menuitem"
                      className="ui-menu-item ui-menu-item-danger"
                      onClick={() => {
                        setMenuOpen(false);
                        setDeleteProjectOpen(true);
                      }}
                    >
                      Delete project…
                    </button>
                  </div>
                ) : null}
              </div>
            </header>

            <div className="mt-8">
              <ProjectWorkspaceComposer projectId={projectId} />
            </div>

            <div className="my-8 h-px bg-[var(--sidebar-border)]" aria-hidden />

            <section>
              <h3 className="text-sm font-semibold text-[var(--foreground)]">Activity</h3>

              {chats.length === 0 ? (
                <p className="mt-6 rounded-lg border border-dashed border-[var(--sidebar-border)] px-4 py-10 text-center text-sm text-[var(--muted)]">
                  No chats yet. Send a message above to start one.
                </p>
              ) : (
                <ul className="mt-6 divide-y divide-[var(--sidebar-border)] border-t border-b border-[var(--sidebar-border)]">
                  {chats.map((c) => (
                    <li key={c.id} className="group flex min-h-0 items-stretch transition-colors hover:bg-[var(--surface-hover)]">
                      <Link
                        href={`/projects/${projectId}/chat/${c.id}`}
                        className="min-w-0 flex-1 px-4 py-3"
                      >
                        <div className="text-sm font-semibold text-[var(--foreground)]">{c.title}</div>
                        <div
                          className="mt-0.5 text-xs text-[var(--muted)]"
                          title={new Date(c.updatedAt).toLocaleString()}
                        >
                          Last message {relativeSidebarTime(c.updatedAt)}
                        </div>
                      </Link>
                      <div
                        className="relative flex shrink-0 items-center pr-2"
                        data-chat-activity-menu={c.id}
                      >
                        <button
                          type="button"
                          aria-label={`Chat options for ${c.title}`}
                          aria-expanded={activityMenuChatId === c.id}
                          aria-haspopup="menu"
                          onClick={(e) => {
                            e.preventDefault();
                            setActivityMenuChatId((cur) => (cur === c.id ? null : c.id));
                          }}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] transition group-hover:text-[var(--foreground)] hover:text-[var(--foreground)]"
                        >
                          <MoreVerticalIcon />
                        </button>
                        {activityMenuChatId === c.id ? (
                          <div
                            role="menu"
                            className="absolute right-2 top-full z-40 mt-1 min-w-[10.5rem] rounded-xl border border-[var(--sidebar-border)] bg-[var(--surface)] py-1 shadow-lg"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              className="flex w-full px-3 py-2.5 text-left text-sm text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                              onClick={() => {
                                setActivityMenuChatId(null);
                                setRenameChatTarget({ id: c.id, title: c.title });
                              }}
                            >
                              Edit name
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="ui-menu-item ui-menu-item-danger"
                              onClick={() => {
                                setActivityMenuChatId(null);
                                const target = { id: c.id, title: c.title };
                                if (settingsCtx?.settings?.confirmBeforeDeleteChats === false) {
                                  void deleteChatConfirmed(target);
                                } else {
                                  setDeleteChatTarget(target);
                                }
                              }}
                            >
                              Delete chat
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <aside className="w-full shrink-0 lg:sticky lg:top-6 lg:w-[min(100%,400px)] lg:self-start">
            <div className="rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)]/50 p-3.5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--foreground)]">Instructions</h3>
              </div>
              <p className="mt-1 text-[13px] leading-snug text-[var(--muted)]">
                Add instructions to tailor how the assistant responds in this project.
              </p>
              <div className="mt-2">
                <AutoGrowInstructionsTextarea
                  value={promptDraft}
                  onChange={(v) => {
                    setPromptDraft(v);
                    setPromptDirty(v !== project.systemPrompt);
                  }}
                  disabled={savingPrompt}
                  placeholder="Be brief and match existing patterns."
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!promptDirty || savingPrompt}
                  onClick={() => void savePrompt()}
                  className="rounded-full bg-[var(--foreground)] px-3.5 py-1.5 text-sm font-medium text-[var(--background)] disabled:opacity-40 hover:bg-[var(--accent-muted)]"
                >
                  {savingPrompt ? "Saving…" : "Save instructions"}
                </button>
                {promptDirty ? (
                  <span className="text-[11px] text-[var(--muted)]">Unsaved changes</span>
                ) : null}
              </div>
            </div>
          </aside>
        </div>
      </div>

      <PromptModal
        open={!!renameChatTarget}
        title="Rename chat"
        label="Shown in your project activity list and chat header."
        defaultValue={renameChatTarget?.title ?? ""}
        confirmLabel="Save"
        onCancel={() => setRenameChatTarget(null)}
        onConfirm={(t) => {
          if (renameChatTarget) void renameChatTitle(renameChatTarget.id, t);
        }}
      />

      <ConfirmModal
        open={deleteProjectOpen}
        title="Delete project"
        message={`Delete “${project.name}” and all ${project.chatCount} chat(s)? This cannot be undone.`}
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteProjectOpen(false)}
        onConfirm={async () => {
          await fetch(`/api/projects/${projectId}`, { method: "DELETE" });
          router.replace("/projects");
          router.refresh();
        }}
      />

      <ConfirmModal
        open={!!deleteChatTarget}
        title="Delete chat"
        message={
          deleteChatTarget
            ? `Delete “${deleteChatTarget.title}”? This removes the conversation and its messages.`
            : ""
        }
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteChatTarget(null)}
        onConfirm={() => void deleteChatConfirmed()}
      />

      <EditProjectModal
        open={editOpen}
        project={{
          id: project.id,
          name: project.name,
          description: project.description,
          chatCount: project.chatCount,
        }}
        onClose={() => setEditOpen(false)}
        onSaved={async () => {
          const r = await fetch(`/api/projects/${projectId}`);
          if (r.status === 404) {
            router.replace("/projects");
            return;
          }
          void loadProject();
          void loadChats();
        }}
      />
    </div>
  );
}
