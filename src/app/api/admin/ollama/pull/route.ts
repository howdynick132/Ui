import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";

/** Legacy streaming endpoint — clients should use `POST /api/admin/ollama/pull/start`. */
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  void req;
  return NextResponse.json(
    {
      error: "Deprecated",
      detail: "Use POST /api/admin/ollama/pull/start with JSON body { \"name\": \"model:tag\" }.",
    },
    { status: 410 }
  );
}
