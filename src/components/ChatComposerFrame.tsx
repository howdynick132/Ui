import type { ReactNode, Ref } from "react";
import { AttachmentPreviewRow, type PreviewFileItem } from "@/components/AttachmentPreviewRow";

type ChatComposerFrameProps = {
  pendingFiles: PreviewFileItem[];
  onRemovePending: (id: string) => void;
  attachmentDisabled?: boolean;
  /** Single textarea — always mounted in the primary cell. */
  primary: ReactNode;
  leading: ReactNode;
  trailing: ReactNode;
  /** Tool chips etc.; hidden in compact mode via CSS. */
  footer?: ReactNode;
  expanded: boolean;
  variant?: "default" | "project" | "landing";
  shellRef?: Ref<HTMLDivElement>;
};

/**
 * One composer grid: compact = leading | primary | trailing;
 * expanded = primary full width, then leading | footer | trailing.
 */
export function ChatComposerFrame({
  pendingFiles,
  onRemovePending,
  attachmentDisabled,
  primary,
  leading,
  trailing,
  footer,
  expanded,
  variant = "default",
  shellRef,
}: ChatComposerFrameProps) {
  const isLanding = variant === "landing";

  return (
    <div
      ref={shellRef}
      className={`composer-shell motion-fade-up ${
        variant === "project"
          ? "composer-shell--project"
          : isLanding
            ? "composer-shell--landing"
            : ""
      }`}
      data-expanded={expanded ? "" : undefined}
    >
      {pendingFiles.length > 0 ? (
        <>
          <AttachmentPreviewRow
            embedded
            items={pendingFiles}
            onRemove={onRemovePending}
            disabled={attachmentDisabled}
          />
          <div className="mx-0 mb-2 h-px shrink-0 bg-[var(--sidebar-border)]/80" aria-hidden />
        </>
      ) : null}
      <div className="composer-grid">
        <div className="composer-leading">{leading}</div>
        <div className="composer-primary">{primary}</div>
        <div className="composer-trailing">{trailing}</div>
        {footer ? <div className="composer-footer">{footer}</div> : null}
      </div>
    </div>
  );
}
