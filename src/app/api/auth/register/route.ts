import { NextResponse } from "next/server";

/**
 * Public self-registration is disabled. The first account is created on `/setup`;
 * additional accounts are created by an admin from Admin → Users.
 */
export async function POST() {
  return NextResponse.json(
    {
      error:
        "Public registration is disabled. Ask an administrator to create an account from Admin → Users.",
    },
    { status: 403 }
  );
}
