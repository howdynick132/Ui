import { z } from "zod";

const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/** Stored in `User.email` — unique login id (not required to be an e-mail address). */
export const loginIdentifierSchema = z
  .string()
  .trim()
  .min(1, "Required")
  .max(255)
  .refine((s) => !CTRL.test(s), "Invalid characters");

export function normalizeLoginIdentifier(raw: string): string {
  return raw.trim().toLowerCase();
}
