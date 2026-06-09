"use client";

import type { ReactNode } from "react";

export function EmptyState({
  title,
  description,
  action,
  className = "",
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-empty-state ${className}`}>
      <p className="ui-empty-state-title">{title}</p>
      {description ? <p className="ui-empty-state-desc">{description}</p> : null}
      {action}
    </div>
  );
}
