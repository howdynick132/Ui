import { effectiveMimeFromParts } from "@/lib/chat-client";

/** `data` = raw base64 (no `data:` prefix) for images — persisted so bubbles can show thumbnails. */
export type StoredAttachmentMeta = { name: string; mimeType: string; data?: string };

export type AttachmentChipCategory =
  | "code"
  | "doc"
  | "audio"
  | "video"
  | "archive"
  | "generic";

/** Classify attachment for chip icon/color (name + MIME). */
export function attachmentChipCategory(name: string, mimeType: string): AttachmentChipCategory {
  const ext = (name.split(".").pop() || "").toLowerCase();
  const mime = effectiveMimeFromParts(name, mimeType);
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
  if (mime.startsWith("video/")) return "video";
  if (
    ["mp4", "mov", "avi", "mkv", "wmv", "flv", "m4v", "mpeg", "mpg", "3gp"].includes(ext)
  ) {
    return "video";
  }
  if (mime.startsWith("audio/") || ["mp3", "wav", "ogg", "flac", "m4a", "aac", "webm"].includes(ext)) {
    return "audio";
  }
  if (["zip", "tar", "gz", "rar", "7z", "bz2", "xz"].includes(ext)) return "archive";
  if (["txt", "md", "csv", "log", "rst"].includes(ext) || mime === "text/plain") return "doc";
  return "generic";
}

export function parseAttachmentsMeta(raw: string | null | undefined): StoredAttachmentMeta[] {
  if (!raw?.trim()) return [];
  try {
    const j = JSON.parse(raw) as unknown;
    if (!Array.isArray(j)) return [];
    return j.filter(
      (x): x is StoredAttachmentMeta =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as StoredAttachmentMeta).name === "string" &&
        typeof (x as StoredAttachmentMeta).mimeType === "string" &&
        ((x as StoredAttachmentMeta).data === undefined || typeof (x as StoredAttachmentMeta).data === "string")
    );
  } catch {
    return [];
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Strip server-appended `### filename` sections so the bubble shows only the user-typed part. */
export function userMessageBodyForDisplay(
  storedContent: string,
  attachmentMeta: StoredAttachmentMeta[]
): string {
  if (attachmentMeta.length === 0) return storedContent;
  let c = storedContent;
  for (const { name } of attachmentMeta) {
    const esc = escapeRegExp(name);
    const re = new RegExp(`\\n\\n### ${esc}\\n[\\s\\S]*?(?=\\n\\n### |$)`);
    c = c.replace(re, "");
  }
  return c.trimEnd();
}
