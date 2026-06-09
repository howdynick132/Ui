"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/auth/bootstrap");
        const d = (await r.json()) as { needsSetup?: boolean };
        if (d.needsSetup) {
          router.replace("/setup");
          return;
        }
      } catch {
        /* continue to login */
      } finally {
        setChecking(false);
      }
    })();
  }, [router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const d = (await r.json()) as {
        error?: string;
        rateLimited?: boolean;
        retryAfterSeconds?: number;
        blockedUntil?: string;
        limitedBy?: string;
      };
      if (!r.ok) {
        if (d.rateLimited && d.error) {
          setError(d.error);
          return;
        }
        setError(d.error ?? "Login failed");
        return;
      }
      router.replace("/chat");
      router.refresh();
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  }

  if (checking) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--background)] px-4">
        <div className="settings-modal-shell w-full max-w-md p-8">
          <Skeleton className="mb-4 h-8 w-32" />
          <Skeleton className="mb-6 h-4 w-48" />
          <Skeleton className="mb-4 h-11 w-full" />
          <Skeleton className="mb-4 h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--background)] px-4">
      <div className="settings-modal-shell w-full max-w-md p-6 shadow-xl motion-fade-up sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Local Chat</p>
        <h1 className="mt-2 text-2xl font-semibold text-[var(--foreground)]">Sign in</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">Use your local account credentials.</p>
        <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4">
          <label className="block">
            <span className="settings-label text-xs uppercase text-[var(--muted)]">User</span>
            <Input
              type="text"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5"
            />
          </label>
          <label className="block">
            <span className="settings-label text-xs uppercase text-[var(--muted)]">Password</span>
            <Input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5"
            />
          </label>
          {error ? <p className="text-sm text-[var(--error-fg)]">{error}</p> : null}
          <Button
            type="submit"
            variant="primary"
            disabled={loading}
            className="mt-2 w-full py-3"
          >
            {loading ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </div>
    </div>
  );
}
