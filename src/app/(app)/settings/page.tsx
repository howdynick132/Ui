"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

export default function SettingsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    window.dispatchEvent(new Event("settings:open"));
    router.replace("/chat");
  }, [router]);

  return (
    <div className="flex h-full items-center justify-center text-sm text-[var(--muted)]">Opening settings…</div>
  );
}
