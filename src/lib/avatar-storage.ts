import { existsSync } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const AVATAR_DIR = "data/avatars";
const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);

export function avatarsDirAbs(): string {
  return path.resolve(process.cwd(), AVATAR_DIR);
}

export function avatarPublicUrl(userId: string): string {
  return `/api/users/${userId}/avatar`;
}

export function avatarFileAbs(profilePicturePath: string): string {
  return path.resolve(process.cwd(), profilePicturePath);
}

export function extForMime(mime: string): string | null {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return null;
}

export function validateAvatarFile(mime: string, size: number): string | null {
  if (!ALLOWED.has(mime)) return "Image must be JPEG, PNG, or WebP";
  if (size > MAX_BYTES) return "Image must be 2 MB or smaller";
  return null;
}

export async function saveAvatarFile(
  userId: string,
  mime: string,
  buffer: Buffer
): Promise<string> {
  const ext = extForMime(mime);
  if (!ext) throw new Error("Unsupported image type");
  const dir = avatarsDirAbs();
  await mkdir(dir, { recursive: true });
  const rel = path.join(AVATAR_DIR, `${userId}.${ext}`);
  const abs = path.resolve(process.cwd(), rel);
  await writeFile(abs, buffer);
  return rel.replace(/\\/g, "/");
}

export async function deleteAvatarFile(profilePicturePath: string | null | undefined): Promise<void> {
  if (!profilePicturePath) return;
  const abs = avatarFileAbs(profilePicturePath);
  if (existsSync(abs)) {
    await unlink(abs).catch(() => undefined);
  }
}

export function avatarContentType(profilePicturePath: string): string {
  const lower = profilePicturePath.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}
