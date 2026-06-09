import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { hostPowerControlsEnabled, triggerHostShutdown } from "@/lib/host-power";

export async function POST() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  if (!hostPowerControlsEnabled()) {
    return NextResponse.json(
      { error: "Host power controls are disabled (ENABLE_HOST_POWER_CONTROLS=0)." },
      { status: 503 }
    );
  }

  triggerHostShutdown();
  return NextResponse.json({ ok: true, message: "Shutdown initiated" });
}
