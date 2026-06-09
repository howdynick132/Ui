"use client";

import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  actions,
  size = "display",
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  size?: "display" | "section";
}) {
  return (
    <header className="flex flex-col gap-4 border-b border-[var(--sidebar-border)] pb-8 sm:flex-row sm:items-end sm:justify-between sm:gap-8">
      <div className="min-w-0 flex-1">
        <h2 className={size === "display" ? "page-display-title" : "page-section-title"}>
          {title}
        </h2>
        {description ? (
          <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--muted)]">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="shrink-0">{actions}</div> : null}
    </header>
  );
}
