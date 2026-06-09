"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  attachmentChipCategory,
  type StoredAttachmentMeta,
} from "@/lib/attachment-display";
import { effectiveMimeFromParts, normalizeAttachmentBase64 } from "@/lib/chat-client";

function extensionOf(name: string): string {
  const i = name.lastIndexOf(".");
  if (i < 0) return "";
  return name.slice(i + 1).toUpperCase() || "FILE";
}

function ChipIcon({ cat }: { cat: ReturnType<typeof attachmentChipCategory> }) {
  const icon =
    cat === "code" ? (
      <span className="font-mono text-[9px] font-bold leading-none text-white">&lt;/&gt;</span>
    ) : cat === "doc" ? (
      <svg className="h-2.5 w-2.5 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zm-1 2l5 5h-5V4zM8 12h8v2H8v-2zm0 4h8v2H8v-2z" />
      </svg>
    ) : cat === "audio" ? (
      <svg className="h-2.5 w-2.5 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
      </svg>
    ) : cat === "video" ? (
      <svg className="h-2.5 w-2.5 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.49l4 3.99V6.5l-4 3.99z" />
      </svg>
    ) : cat === "archive" ? (
      <svg className="h-2.5 w-2.5 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M20 6h-2.18c.11-.31.18-.65.18-1a2 2 0 00-2-2c-.7 0-1.37.37-1.73.91L12 4 9.73 3.09A2 2 0 006 4c0 .35.07.69.18 1H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-5-2c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zM4 8h10v11H4V8z" />
      </svg>
    ) : (
      <svg className="h-2.5 w-2.5 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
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
    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${bg}`}>{icon}</span>
  );
}

function FileAttachmentChip({ a }: { a: StoredAttachmentMeta }) {
  const mime = effectiveMimeFromParts(a.name, a.mimeType);
  const cat = attachmentChipCategory(a.name, mime);
  const ext = extensionOf(a.name);
  const isImg = mime.startsWith("image/");
  return (
    <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--sidebar-border)] bg-[var(--chip-bg)] py-1 pl-1.5 pr-2">
      {isImg ? (
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-zinc-600">
          <svg className="h-2.5 w-2.5 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z" />
          </svg>
        </span>
      ) : (
        <ChipIcon cat={cat} />
      )}
      <div className="min-w-0">
        <div className="max-w-[140px] truncate text-[11px] font-medium text-[var(--foreground)]">{a.name}</div>
        <div className="text-[9px] font-semibold uppercase text-[var(--muted)]">
          {isImg ? "IMG" : ext || "FILE"}
        </div>
      </div>
    </div>
  );
}

function ImageLightbox({
  dataUrl,
  name,
  onClose,
}: {
  dataUrl: string;
  name: string;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/85 p-4 pt-16"
      role="dialog"
      aria-modal="true"
      aria-label={name ? `Preview: ${name}` : "Image preview"}
      onClick={onClose}
    >
      <button
        type="button"
        aria-label="Close preview"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="absolute right-4 top-4 z-[2001] flex h-10 w-10 items-center justify-center rounded-full bg-[var(--panel)] text-2xl font-light leading-none text-[var(--foreground)] shadow-lg ring-1 ring-[var(--sidebar-border)] transition hover:bg-[var(--surface-hover)]"
      >
        ×
      </button>
      <div
        className="pointer-events-auto max-h-[min(88dvh,100%)] max-w-[min(96vw,100%)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={dataUrl}
          alt={name || "Attached image"}
          className="max-h-[85dvh] max-w-full rounded-lg object-contain shadow-2xl ring-1 ring-white/10"
        />
      </div>
    </div>,
    document.body
  );
}

function SentImagePreview({
  a,
  onExpand,
  variant,
}: {
  a: StoredAttachmentMeta;
  onExpand: (dataUrl: string, name: string) => void;
  variant: "inBubble" | "detached";
}) {
  const mime = effectiveMimeFromParts(a.name, a.mimeType);
  const raw = a.data?.trim() ? normalizeAttachmentBase64(a.data) : "";
  const dataUrl = raw ? `data:${mime};base64,${raw}` : null;
  const [broken, setBroken] = useState(false);

  if (!dataUrl || broken) {
    return <FileAttachmentChip a={a} />;
  }

  const isDetached = variant === "detached";
  const btnClass = isDetached
    ? "relative w-full max-w-full cursor-zoom-in overflow-hidden rounded-[1.75rem] bg-transparent p-0 text-left shadow-lg shadow-black/25 outline-none ring-1 ring-white/10 transition hover:ring-2 hover:ring-[var(--foreground)]/25 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
    : "relative shrink-0 max-w-[min(100%,320px)] cursor-zoom-in overflow-hidden rounded-xl border border-[var(--sidebar-border)] bg-[var(--panel)] p-0 text-left outline-none transition hover:ring-2 hover:ring-[var(--foreground)]/20 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";
  const imgClass = isDetached
    ? "pointer-events-none max-h-[min(70dvh,22rem)] w-full object-contain object-center"
    : "pointer-events-none max-h-52 w-full object-contain object-center";

  return (
    <button
      type="button"
      onClick={() => onExpand(dataUrl, a.name || "Attached image")}
      className={btnClass}
      title="View larger"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={dataUrl}
        alt={a.name || "Attached image"}
        className={imgClass}
        onError={() => setBroken(true)}
      />
    </button>
  );
}

/** Read-only attachment strip for sent user messages (no remove). */
export function UserAttachmentChips({
  items,
  variant = "inBubble",
}: {
  items: StoredAttachmentMeta[];
  variant?: "inBubble" | "detached";
}) {
  const [lightbox, setLightbox] = useState<{ dataUrl: string; name: string } | null>(null);
  const closeLightbox = useCallback(() => setLightbox(null), []);

  if (items.length === 0) return null;

  const rowClass =
    variant === "detached"
      ? "flex w-full max-w-full flex-col gap-2"
      : "mb-2 flex max-w-full flex-wrap gap-2 overflow-x-auto pb-0.5";

  return (
    <>
      <div className={rowClass}>
        {items.map((a, i) => {
          const mime = effectiveMimeFromParts(a.name, a.mimeType);
          const hasImageData = Boolean(mime.startsWith("image/") && a.data?.trim());
          return (
            <div key={`${a.name}-${a.mimeType}-${i}`} className={variant === "detached" ? "w-full" : undefined}>
              {hasImageData ? (
                <SentImagePreview
                  a={a}
                  variant={variant}
                  onExpand={(url, name) => setLightbox({ dataUrl: url, name })}
                />
              ) : (
                <FileAttachmentChip a={a} />
              )}
            </div>
          );
        })}
      </div>
      {lightbox ? (
        <ImageLightbox
          dataUrl={lightbox.dataUrl}
          name={lightbox.name}
          onClose={closeLightbox}
        />
      ) : null}
    </>
  );
}
