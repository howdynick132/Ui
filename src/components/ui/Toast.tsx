"use client";

import * as React from "react";
import { createPortal } from "react-dom";

export function Toast({
  message,
  open,
  onDismiss,
  durationMs = 2400,
}: {
  message: string;
  open: boolean;
  onDismiss: () => void;
  durationMs?: number;
}) {
  React.useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(onDismiss, durationMs);
    return () => window.clearTimeout(t);
  }, [open, onDismiss, durationMs]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="ui-toast" role="status" aria-live="polite">
      {message}
    </div>,
    document.body
  );
}
