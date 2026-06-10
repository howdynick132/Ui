import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  deleteAvatarFile,
  saveAvatarFile,
  validateAvatarFile,
} from "@/lib/avatar-storage";
import { serializeUserSettings } from "@/lib/user-settings-serialize";
import { USER_SETTINGS_SELECT } from "@/lib/user-settings-types";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  const err = validateAvatarFile(file.type, file.size);
  if (err) return NextResponse.json({ error: err }, { status: 400 });

  const buffer = Buffer.from(await file.arrayBuffer());
  const fresh = await prisma.user.findUnique({
    where: { id: user.id },
    select: { profilePicturePath: true },
  });
  if (!fresh) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await deleteAvatarFile(fresh.profilePicturePath);
  const rel = await saveAvatarFile(user.id, file.type, buffer);

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { profilePicturePath: rel },
    select: USER_SETTINGS_SELECT,
  });

  return NextResponse.json({ ok: true, ...(await serializeUserSettings(updated)) });
}

export async function DELETE() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const fresh = await prisma.user.findUnique({
    where: { id: user.id },
    select: { profilePicturePath: true },
  });
  if (!fresh) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await deleteAvatarFile(fresh.profilePicturePath);

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { profilePicturePath: null },
    select: USER_SETTINGS_SELECT,
  });

  return NextResponse.json({ ok: true, ...(await serializeUserSettings(updated)) });
}
