"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { effectiveMimeType, isImageFile } from "@/lib/chat-client";

export type PreviewFileItem = { id: string; file: File };

type Props = {
  items: PreviewFileItem[];
  onRemove: (id: string) => void;
  disabled?: boolean;
  /** When true, no outer card — sits inside a parent composer shell. */
  embedded?: boolean;
};

function extensionOf(name: string): string {
  const i = name.lastIndexOf(".");
  if (i < 0) return "";
  return name.slice(i + 1).toUpperCase() || "FILE";
}

type Category = "code" | "doc" | "audio" | "video" | "archive" | "generic";

function fileCategory(file: File): Category {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const mime = effectiveMimeType(file);
  if (
    [
      "html",
      "htm",
      "css",
      "js",
      "jsx",
      "ts",
      "tsx",
      "mjs",
      "cjs",
      "json",
      "py",
      "rb",
      "go",
      "rs",
      "java",
      "kt",
      "swift",
      "c",
      "cpp",
      "h",
      "cs",
      "php",
      "sql",
      "sh",
      "yaml",
      "yml",
      "xml",
    ].includes(ext)
  ) {
    return "code";
  }
  if (mime.startsWith("video/")) {
    return "video";
  }
  if (
    ["mp4", "mov", "avi", "mkv", "wmv", "flv", "m4v", "mpeg", "mpg", "3gp"].includes(ext)
  ) {
    return "video";
  }
  if (mime.startsWith("audio/") || ["mp3", "wav", "ogg", "flac", "m4a", "aac", "webm"].includes(ext)) {
    return "audio";
  }
  if (["zip", "tar", "gz", "rar", "7z", "bz2", "xz"].includes(ext)) {
    return "archive";
  }
  if (["txt", "md", "csv", "log", "rst"].includes(ext) || mime === "text/plain") {
    return "doc";
  }
  return "generic";
}

function CategoryBadge({ cat, label }: { cat: Category; label: string }) {
  const icon =
    cat === "code" ? (
      <span className="font-mono text-[10px] font-bold leading-none text-white">&lt;/&gt;</span>
    ) : cat === "doc" ? (
      <svg className="h-3 w-3 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zm-1 2l5 5h-5V4zM8 12h8v2H8v-2zm0 4h8v2H8v-2z" />
      </svg>
    ) : cat === "audio" ? (
      <svg className="h-3 w-3 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
      </svg>
    ) : cat === "video" ? (
      <svg className="h-3 w-3 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.49l4 3.99V6.5l-4 3.99z" />
      </svg>
    ) : cat === "archive" ? (
      <svg className="h-3 w-3 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M20 6h-2.18c.11-.31.18-.65.18-1a2 2 0 00-2-2c-.7 0-1.37.37-1.73.91L12 4 9.73 3.09A2 2 0 006 4c0 .35.07.69.18 1H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-5-2c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zM4 8h10v11H4V8z" />
      </svg>
    ) : (
      <svg className="h-3 w-3 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zm4 18H6V4h7v5h5v11z" />
      </svg>
    );
  const bg =
    cat === "code"
      ? "bg-red-600"
      : cat === "doc"
        ? "bg-zinc-600"
        : cat === "audio"
          ? "bg-red-600"
          : cat === "video"
            ? "bg-red-600"
            : cat === "archive"
              ? "bg-amber-600"
              : "bg-zinc-600";
  return (
    <div className="mt-auto flex items-center gap-1.5">
      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded ${bg}`}>{icon}</span>
      <span className="text-[11px] font-medium uppercase text-[var(--foreground)]">
        {label}
      </span>
    </div>
  );
}

/**
 * Keep one blob URL per attachment id; only create/revoke when ids change or files are replaced.
 * Avoids broken previews when parent re-renders with a new `items` array reference.
 */
function useStableImageObjectUrls(items: PreviewFileItem[]) {
  const mapRef = useRef<Map<string, string>>(new Map());
  const [, setVer] = useState(0);

  useLayoutEffect(() => {
    const map = mapRef.current;
    const wanted = new Set(items.map((p) => p.id));

    for (const id of [...map.keys()]) {
      if (!wanted.has(id)) {
        const u = map.get(id);
        if (u) URL.revokeObjectURL(u);
        map.delete(id);
      }
    }

    for (const p of items) {
      if (!isImageFile(p.file)) continue;
      if (map.has(p.id)) continue;
      map.set(p.id, URL.createObjectURL(p.file));
    }

    setVer((v) => v + 1);
  }, [items]);

  useEffect(() => {
    const map = mapRef.current;
    return () => {
      map.forEach((u) => URL.revokeObjectURL(u));
      map.clear();
    };
  }, []);

  return mapRef;
}

export function AttachmentPreviewRow({ items, onRemove, disabled, embedded }: Props) {
  const thumbUrlMapRef = useStableImageObjectUrls(items);
  const [imgFailedIds, setImgFailedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const ids = new Set(items.map((p) => p.id));
    setImgFailedIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      for (const id of prev) {
        if (ids.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [items]);

  if (items.length === 0) return null;

  const shell = embedded
    ? "px-2 pb-1 pt-1"
    : "rounded-2xl border border-[var(--sidebar-border)] bg-[var(--inset)] px-2 py-2";

  return (
    <div className={shell}>
      <div className="flex max-w-full gap-2 overflow-x-auto pb-0.5 pt-0.5">
        {items.map((p) => {
          const url = thumbUrlMapRef.current.get(p.id);
          const ext = extensionOf(p.file.name);
          const cat = fileCategory(p.file);
          const showImage = Boolean(url) && !imgFailedIds.has(p.id);
          return (
            <div
              key={p.id}
              className="relative shrink-0"
            >
              {showImage ? (
                <div className="relative h-[88px] w-[88px] overflow-hidden rounded-xl border border-[var(--sidebar-border)] bg-[var(--panel)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt=""
                    className="h-full w-full object-cover"
                    onError={() =>
                      setImgFailedIds((prev) => {
                        if (prev.has(p.id)) return prev;
                        const next = new Set(prev);
                        next.add(p.id);
                        return next;
                      })
                    }
                  />
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onRemove(p.id)}
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--foreground)]/75 text-sm text-[var(--background)] hover:bg-[var(--foreground)]/90 disabled:opacity-40"
                    aria-label={`Remove ${p.file.name}`}
                  >
                    ×
                  </button>
                </div>
              ) : (
                <div className="relative flex h-[88px] w-[120px] flex-col rounded-xl border border-[var(--sidebar-border)] bg-[var(--chip-bg)] p-2 pr-7">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onRemove(p.id)}
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--foreground)]/55 text-sm text-[var(--background)] hover:bg-[var(--foreground)]/70 disabled:opacity-40"
                    aria-label={`Remove ${p.file.name}`}
                  >
                    ×
                  </button>
                  <div className="min-h-0 flex-1 truncate text-left text-[11px] font-medium text-[var(--foreground)]">
                    {p.file.name || "File"}
                  </div>
                  <CategoryBadge cat={cat} label={ext || "FILE"} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
