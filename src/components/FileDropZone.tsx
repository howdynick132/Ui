"use client";

import { useCallback, useState, type DragEvent, type ReactNode } from "react";

function isFileDragEvent(e: DragEvent<Element>): boolean {
  const types = e.dataTransfer?.types;
  if (!types) return false;
  const list = Array.from(types as Iterable<string>);
  return list.includes("Files") || list.includes("application/x-moz-file");
}

type Props = {
  /** When false, drag state is ignored and drops are not handled. */
  enabled: boolean;
  onFilesDropped: (files: FileList) => void;
  children: ReactNode;
  className?: string;
};

/**
 * Wraps a region so file drags show a drop overlay and dropping adds files.
 * Uses dragenter/dragleave with relatedTarget checks to avoid flicker over children.
 */
export function FileDropZone({ enabled, onFilesDropped, children, className }: Props) {
  const [overlay, setOverlay] = useState(false);

  const onDragEnter = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (!enabled || !isFileDragEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setOverlay(true);
    },
    [enabled]
  );

  const onDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const related = e.relatedTarget as Node | null;
    if (related && e.currentTarget.contains(related)) return;
    setOverlay(false);
  }, []);

  const onDragOver = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (!enabled || !isFileDragEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "copy";
    },
    [enabled]
  );

  const onDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (!enabled || !isFileDragEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setOverlay(false);
      const dt = e.dataTransfer.files;
      if (dt?.length) onFilesDropped(dt);
    },
    [enabled, onFilesDropped]
  );

  return (
    <div
      className={className}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {children}
      {overlay ? (
        <div
          className="pointer-events-none absolute inset-0 z-[80] m-2 flex items-center justify-center rounded-lg border-2 border-dashed border-[var(--foreground)]/55 bg-[var(--background)]/72 p-6 shadow-lg backdrop-blur-sm"
          aria-hidden
        >
          <div className="flex flex-col items-center gap-3 text-[var(--foreground)]">
            <svg
              width="40"
              height="40"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="text-[var(--foreground)]"
              aria-hidden
            >
              <path
                d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="text-center text-lg font-medium">Drop files here</span>
            <span className="text-center text-xs text-[var(--muted)]">Release to attach</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
