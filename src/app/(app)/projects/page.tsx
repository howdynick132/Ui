"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { CreateProjectModal } from "@/components/projects/CreateProjectModal";
import { EditProjectModal } from "@/components/projects/EditProjectModal";
import {
  ProjectSortDropdown,
  type ProjectSortMode,
} from "@/components/projects/ProjectSortDropdown";
import { ProjectsTopBar } from "@/components/projects/ProjectsTopBar";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProjectCardSkeleton } from "@/components/ui/Skeleton";
import { relativeSidebarTime } from "@/lib/chat-time-sections";

const PROJECTS_SORT_STORAGE_KEY = "projects-sort-v1";

type ProjectRow = {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  chatCount: number;
};

function sortProjectsByMode(list: ProjectRow[], mode: ProjectSortMode): ProjectRow[] {
  const copy = [...list];
  const t = (d: string) => new Date(d).getTime();
  if (mode === "activity") {
    copy.sort((a, b) => t(b.lastActivityAt) - t(a.lastActivityAt));
  } else if (mode === "edited") {
    copy.sort((a, b) => t(b.updatedAt) - t(a.updatedAt));
  } else {
    copy.sort((a, b) => t(b.createdAt) - t(a.createdAt));
  }
  return copy;
}

function PencilIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 20h9M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4L16.5 3.5z" />
    </svg>
  );
}

function ChevronRightIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}

export default function ProjectsIndexPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<ProjectRow | null>(null);
  const [sortMode, setSortMode] = useState<ProjectSortMode>("activity");

  useLayoutEffect(() => {
    try {
      const v = localStorage.getItem(PROJECTS_SORT_STORAGE_KEY);
      if (v === "activity" || v === "edited" || v === "created") setSortMode(v);
    } catch {
      /* ignore */
    }
  }, []);

  const setSortModePersist = useCallback((mode: ProjectSortMode) => {
    setSortMode(mode);
    try {
      localStorage.setItem(PROJECTS_SORT_STORAGE_KEY, mode);
    } catch {
      /* ignore */
    }
  }, []);

  const sortedProjects = useMemo(
    () => sortProjectsByMode(projects, sortMode),
    [projects, sortMode],
  );

  const load = useCallback(async () => {
    setLoadError(null);
    setProjectsLoading(true);
    try {
      const r = await fetch("/api/projects");
      if (!r.ok) {
        setLoadError("Could not load projects.");
        return;
      }
      const d = (await r.json()) as { projects?: ProjectRow[] };
      const raw = d.projects ?? [];
      setProjects(
        raw.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
          lastActivityAt: p.lastActivityAt ?? p.updatedAt,
          chatCount: p.chatCount,
        })),
      );
    } catch {
      setLoadError("Could not load projects.");
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--background)]">
      <ProjectsTopBar title="Projects" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 sm:py-12">
          <PageHeader
            title="Your workspaces"
            description="Each project groups chats and adds optional AI instructions. Project chats live here, separate from your main chat list."
            actions={
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="settings-button settings-button-primary px-5 py-3"
              >
                New project
              </button>
            }
          />

          {loadError ? (
            <p className="mt-10 text-center text-sm text-[var(--error-fg)]">{loadError}</p>
          ) : null}

          {projectsLoading ? (
            <ul className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <li key={i}>
                  <ProjectCardSkeleton />
                </li>
              ))}
            </ul>
          ) : null}

          {!projectsLoading && !loadError && projects.length === 0 ? (
            <EmptyState
              className="mt-14 rounded-lg border border-dashed border-[var(--sidebar-border)] bg-[var(--surface)]/35"
              title="No projects yet"
              description="Create one with a name and description. You'll set model-facing instructions on the project page next."
              action={
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="settings-button settings-button-primary mt-2"
                >
                  Create your first project
                </button>
              }
            />
          ) : null}

          {!projectsLoading && projects.length > 0 ? (
            <div className="mt-10 flex flex-col gap-4">
              <div className="flex justify-end">
                <ProjectSortDropdown value={sortMode} onChange={setSortModePersist} />
              </div>
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {sortedProjects.map((p) => (
                  <li key={p.id} className="group flex h-full min-h-0 min-w-0">
                    <div className="relative flex h-full min-h-[148px] w-full min-w-0 flex-row overflow-hidden rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)]/55 pl-5 pr-2 shadow-sm ring-1 ring-transparent transition hover:border-[var(--foreground)]/12 hover:bg-[var(--surface-hover)]/45 hover:ring-[var(--foreground)]/8">
                      <div
                        className="pointer-events-none absolute left-3 top-4 bottom-4 z-[1] w-1 rounded-full bg-gradient-to-b from-[var(--muted)]/90 to-[var(--muted)]/40"
                        aria-hidden
                      />
                      <Link
                        href={`/projects/${p.id}`}
                        className="flex min-h-0 min-w-0 flex-1 flex-col py-4 pl-1 pr-2"
                      >
                        <h3 className="line-clamp-2 shrink-0 text-lg font-semibold leading-snug text-[var(--foreground)]">
                          {p.name}
                        </h3>
                        <p className="mt-2 min-h-0 flex-1 overflow-hidden text-sm leading-relaxed text-[var(--muted)] line-clamp-3">
                          {p.description.trim() || "No description yet — edit on the project page."}
                        </p>
                        <div className="mt-4 flex shrink-0 flex-wrap items-center gap-2">
                          <span className="inline-flex items-center rounded-full bg-[var(--background)]/80 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--foreground)] ring-1 ring-[var(--sidebar-border)]">
                            {p.chatCount === 1 ? "1 chat" : `${p.chatCount} chats`}
                          </span>
                          <span
                            className="text-[11px] tabular-nums text-[var(--muted)]"
                            title={new Date(p.lastActivityAt).toLocaleString()}
                          >
                            Active {relativeSidebarTime(p.lastActivityAt)}
                          </span>
                        </div>
                      </Link>
                      <div className="flex shrink-0 items-center gap-0.5 self-stretch py-4">
                        <button
                          type="button"
                          title="Edit project"
                          aria-label={`Edit project ${p.name}`}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                          onClick={(e) => {
                            e.preventDefault();
                            setEditTarget(p);
                          }}
                        >
                          <PencilIcon />
                        </button>
                        <Link
                          href={`/projects/${p.id}`}
                          title="Open project"
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                        >
                          <ChevronRightIcon className="transition group-hover:translate-x-0.5 group-hover:text-[var(--foreground)]" />
                        </Link>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      <CreateProjectModal
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onCreate={async ({ name, description }) => {
          const r = await fetch("/api/projects", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, description }),
          });
          if (!r.ok) return;
          const d = (await r.json()) as { project?: { id: string } };
          setCreateOpen(false);
          void load();
          if (d.project?.id) {
            router.push(`/projects/${d.project.id}`);
          }
        }}
      />

      <EditProjectModal
        open={!!editTarget}
        project={
          editTarget
            ? {
                id: editTarget.id,
                name: editTarget.name,
                description: editTarget.description,
                chatCount: editTarget.chatCount,
              }
            : null
        }
        onClose={() => setEditTarget(null)}
        onSaved={() => void load()}
      />
    </div>
  );
}
