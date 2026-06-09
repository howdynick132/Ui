import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { hostPowerControlsEnabled, triggerHostReboot } from "@/lib/host-power";

export async function POST() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  if (!hostPowerControlsEnabled()) {
    return NextResponse.json(
      { error: "Host power controls are disabled (ENABLE_HOST_POWER_CONTROLS=0)." },
      { status: 503 }
    );
  }

  triggerHostReboot();
  return NextResponse.json({ ok: true, message: "Reboot initiated" });
}
