"use client";

import Link from "next/link";
import { MainChatHeader } from "@/components/MainChatHeader";
import { MobileNavMenuButton } from "@/components/MobileNavMenuButton";

function ChevronBackIcon({ className }: { className?: string }) {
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
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

export function ProjectsTopBar({
  title,
  backHref,
  backLabel = "Back",
}: {
  /** Omit or leave empty to show only the back control (and spacer) in the title row. */
  title?: string;
  backHref?: string;
  backLabel?: string;
}) {
  const showTitle = Boolean(title?.trim());
  return (
    <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[var(--sidebar-border)] px-4 py-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <MobileNavMenuButton />
        {backHref ? (
          <Link
            href={backHref}
            className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-[var(--muted)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <ChevronBackIcon className="h-5 w-5" />
            <span className="hidden sm:inline">{backLabel}</span>
          </Link>
        ) : null}
        {showTitle ? (
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-[var(--foreground)]">
            {title}
          </h1>
        ) : (
          <span className="min-w-0 flex-1" aria-hidden />
        )}
      </div>
      <MainChatHeader />
    </div>
  );
}
