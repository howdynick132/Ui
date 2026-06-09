export type AttachmentPayload = {
  name: string;
  mimeType: string;
  data: string;
};

/** Max raw file size before base64 (matches UI validation). */
export const MAX_ATTACHMENT_BYTES = 12 * 1024 * 1024;

/** ~12 MB binary → base64 length upper bound */
export const MAX_ATTACHMENT_BASE64_CHARS = 17_500_000;

/** Cap total base64 payload per request (several attachments). */
export const MAX_TOTAL_ATTACHMENTS_BASE64 = 36_000_000;

export type ApiErrorBody = {
  error?: string;
  detail?: string;
  status?: number;
  code?: string;
};

export function formatApiError(err: ApiErrorBody, fallback = "Request failed"): string {
  const detail = err.detail?.trim();
  const error = err.error?.trim();
  const main = detail || error || "";
  const status =
    typeof err.status === "number" && err.status > 0 ? ` (HTTP ${err.status})` : "";
  const combined = `${main}${status}`.trim();
  return combined || fallback;
}

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  heic: "image/heic",
  heif: "image/heif",
  avif: "image/avif",
};

export function effectiveMimeFromParts(fileName: string, mimeType: string): string {
  if (mimeType && mimeType !== "application/octet-stream") {
    return mimeType;
  }
  const name = fileName.toLowerCase();
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1) : "";
  return EXT_TO_MIME[ext] || mimeType || "application/octet-stream";
}

export function effectiveMimeType(file: File): string {
  return effectiveMimeFromParts(file.name, file.type);
}

/** Strip optional `data:*;base64,` prefix and whitespace from stored/uploaded base64. */
export function normalizeAttachmentBase64(raw: string): string {
  return raw.replace(/^data:[^;]+;base64,/, "").replace(/\s/g, "");
}

export function isImageFile(file: File): boolean {
  return effectiveMimeType(file).startsWith("image/");
}

/** Collect image/file blobs from a paste event (does not replace text paste when no files). */
export function filesFromClipboard(data: DataTransfer | null): File[] {
  if (!data) return [];
  const out: File[] = [];
  if (data.files?.length) {
    for (let i = 0; i < data.files.length; i++) {
      out.push(data.files[i]);
    }
  }
  if (out.length) return dedupeFiles(out);
  const items = data.items;
  if (!items?.length) return [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind !== "file") continue;
    const f = item.getAsFile();
    if (!f) continue;
    const type = f.type || item.type || "";
    const name =
      f.name?.trim() ||
      (type.startsWith("image/") ? `pasted-image.${type === "image/png" ? "png" : "jpg"}` : "pasted-file");
    out.push(
      f.name?.trim()
        ? f
        : new File([f], name, { type: type || "application/octet-stream" })
    );
  }
  return dedupeFiles(out);
}

function dedupeFiles(files: File[]): File[] {
  if (files.length <= 1) return files;
  const seen = new Set<string>();
  const next: File[] = [];
  for (const f of files) {
    const key = `${f.name}:${f.size}:${f.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(f);
  }
  return next;
}

export async function fileToAttachment(file: File): Promise<AttachmentPayload> {
  const mimeType = effectiveMimeType(file);
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = r.result as string;
      const i = s.indexOf(",");
      const data = i >= 0 ? s.slice(i + 1) : s;
      resolve({
        name: file.name?.trim() || "attachment",
        mimeType,
        data,
      });
    };
    r.onerror = () => reject(r.error ?? new Error("read failed"));
    r.readAsDataURL(file);
  });
}
