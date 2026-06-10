import { NextResponse } from "next/server";
import si from "systeminformation";
import { getSessionUser } from "@/lib/auth";
import { computeStorageBreakdown } from "@/lib/server-storage-breakdown";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const fsSize = await si.fsSize();
    const rootFs = fsSize.find((f) => f.mount === "/") ?? fsSize[0];
    if (!rootFs || typeof rootFs.used !== "number") {
      return NextResponse.json({ storage: null });
    }

    const breakdown = await computeStorageBreakdown(rootFs.used);
    return NextResponse.json({
      storage: {
        size: rootFs.size,
        used: rootFs.used,
        use: rootFs.use,
        mount: rootFs.mount,
        breakdown,
      },
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ error: "Storage unavailable", detail: message }, { status: 500 });
  }
}
