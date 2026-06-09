"use client";

import { useCallback, useEffect, useState } from "react";

export function AdminConnectionsPanel() {
  const [baseUrl, setBaseUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/ollama/models");
      const d = (await r.json()) as { baseUrl?: string; error?: string };
      if (!r.ok) {
        setError(d.error ?? "Could not load");
        return;
      }
      setBaseUrl(d.baseUrl ?? null);
      setError(null);
    } catch {
      setError("Network error");
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h2 className="text-sm font-semibold text-[var(--foreground)]">Ollama API</h2>
      <p className="text-sm text-[var(--muted)]">
        The application connects to Ollama using the server base URL from the environment (
        <code className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-[var(--foreground)]">
          OLLAMA_BASE_URL
        </code>
        ). Admin model operations use this same instance URL (not per-user overrides).
      </p>
      {error ? <p className="text-sm text-[var(--error-fg)]">{error}</p> : null}
      <div className="rounded-lg border border-[var(--sidebar-border)] bg-[var(--surface)] p-5">
        <div className="text-xs font-semibold uppercase text-[var(--muted)]">Effective URL</div>
        <code className="mt-2 block break-all text-sm text-[var(--foreground)]">
          {baseUrl ?? "—"}
        </code>
      </div>
    </div>
  );
}
