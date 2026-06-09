import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import {
  abortUpstreamForAdmin,
  forceFinalizeStaleProxyRow,
  markAdminProxyCancelled,
} from "@/lib/developer-ollama-proxy-registry";
import prisma from "@/lib/prisma";

const bodySchema = z.object({ id: z.string().min(1) });

export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const { id } = parsed.data;
  const row = await prisma.developerOllamaProxyRequest.findUnique({ where: { id } });
  if (!row) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (row.endedAt != null) {
    return NextResponse.json({ ok: true, alreadyEnded: true });
  }

  markAdminProxyCancelled(id);
  const hadLiveUpstream = abortUpstreamForAdmin(id);
  if (!hadLiveUpstream) {
    await forceFinalizeStaleProxyRow(
      id,
      "Cancelled from admin dashboard (no active upstream — stale or finished elsewhere)"
    );
  }

  return NextResponse.json({ ok: true, abortedLiveUpstream: hadLiveUpstream });
}
