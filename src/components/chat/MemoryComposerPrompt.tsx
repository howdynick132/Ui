"use client";

import { AiStatusShimmerText } from "@/components/AiStatusScan";

export type MemoryComposerPhase = "extracting" | "proposal" | "saved";

export type MemoryComposerPromptProps = {
  phase: MemoryComposerPhase;
  content?: string;
  onApprove?: () => void;
  onDeny?: () => void;
};

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      aria-hidden
    >
      <path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MemoryComposerPrompt({
  phase,
  content,
  onApprove,
  onDeny,
}: MemoryComposerPromptProps) {
  if (phase === "extracting") {
    return (
      <div className="memory-composer-anchor flex justify-center pb-1">
        <div className="memory-composer-pill memory-composer-pill--enter">
          <AiStatusShimmerText>Model is creating a memory…</AiStatusShimmerText>
        </div>
      </div>
    );
  }

  if (phase === "saved") {
    return (
      <div className="memory-composer-anchor flex justify-center pb-1">
        <div className="memory-composer-pill memory-composer-pill--enter memory-composer-pill--saved">
          <CheckIcon className="shrink-0 text-[var(--success-fg,var(--foreground))]" />
          <span className="text-sm font-medium text-[var(--foreground)]">Memory saved!</span>
        </div>
      </div>
    );
  }

  return (
    <div className="memory-composer-card memory-composer-card--enter">
      <p className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">Memory</p>
      <h3 className="mt-1 text-base font-semibold text-[var(--foreground)]">Save to memories?</h3>
      <p className="mt-2 text-sm text-[var(--muted)]">The assistant would like to add this:</p>
      <p className="mt-2 rounded-xl bg-[var(--control-bg)] px-4 py-3 text-sm leading-relaxed text-[var(--foreground)]">
        {content}
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onDeny} className="settings-button settings-button-secondary">
          Deny
        </button>
        <button type="button" onClick={onApprove} className="settings-button settings-button-primary">
          Approve
        </button>
      </div>
    </div>
  );
}
