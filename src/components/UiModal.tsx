"use client";

import * as React from "react";
import { copyTextToClipboard } from "@/lib/clipboard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ModalShell } from "@/components/ui/ModalShell";

type ConfirmProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
};

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "OK",
  cancelLabel = "Cancel",
  danger,
  onConfirm,
  onCancel,
}: ConfirmProps) {
  const [busy, setBusy] = React.useState(false);
  return (
    <ModalShell
      open={open}
      onClose={() => !busy && onCancel()}
      aria-labelledby="confirm-title"
      panelClassName="w-full max-w-md rounded-[var(--radius-modal)] border border-[var(--sidebar-border)] bg-[var(--inset)] p-6 shadow-2xl"
    >
      <h2 id="confirm-title" className="text-lg font-semibold text-[var(--foreground)]">
        {title}
      </h2>
      <p className="mt-2 whitespace-pre-line text-sm text-[var(--muted)]">{message}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button
          variant={danger ? "danger" : "primary"}
          disabled={busy}
          className="rounded-xl px-4 py-2"
          onClick={async () => {
            setBusy(true);
            try {
              await Promise.resolve(onConfirm());
              onCancel();
            } finally {
              setBusy(false);
            }
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </ModalShell>
  );
}

type PromptProps = {
  open: boolean;
  title: string;
  label?: string;
  defaultValue: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
};

export function PromptModal({
  open,
  title,
  label,
  defaultValue,
  confirmLabel = "Save",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
}: PromptProps) {
  const [val, setVal] = React.useState(defaultValue);
  React.useEffect(() => {
    if (open) setVal(defaultValue);
  }, [open, defaultValue]);

  return (
    <ModalShell
      open={open}
      onClose={onCancel}
      aria-labelledby="prompt-title"
      panelClassName="w-full max-w-md rounded-[var(--radius-modal)] border border-[var(--sidebar-border)] bg-[var(--inset)] p-6 shadow-2xl"
    >
      <h2 id="prompt-title" className="text-lg font-semibold text-[var(--foreground)]">
        {title}
      </h2>
      {label ? <p className="mt-1 text-sm text-[var(--muted)]">{label}</p> : null}
      <Input
        autoFocus
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const t = val.trim();
            if (t) onConfirm(t);
            onCancel();
          }
        }}
        className="mt-4"
      />
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button
          variant="primary"
          className="rounded-xl px-4 py-2"
          onClick={() => {
            const t = val.trim();
            if (t) onConfirm(t);
            onCancel();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </ModalShell>
  );
}

type AlertProps = {
  open: boolean;
  title?: string;
  message: string;
  variant?: "default" | "caution";
  onClose: () => void;
};

type PillConfirmProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  extraActions?: { label: string; onClick: () => void | Promise<void> }[];
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
};

export function ConfirmModalPill({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  extraActions,
  danger,
  onConfirm,
  onCancel,
}: PillConfirmProps) {
  const [busy, setBusy] = React.useState(false);
  return (
    <ModalShell
      open={open}
      onClose={() => !busy && onCancel()}
      aria-labelledby="pill-confirm-title"
      panelClassName="w-full max-w-md rounded-[var(--radius-modal)] border border-[var(--sidebar-border)] bg-[var(--inset)] p-6 shadow-2xl"
    >
      <h2 id="pill-confirm-title" className="text-lg font-semibold text-[var(--foreground)]">
        {title}
      </h2>
      <p className="mt-2 text-sm text-[var(--muted)]">{message}</p>
      <div className="mt-8 flex flex-wrap items-center justify-end gap-2">
        {extraActions?.map((a) => (
          <Button
            key={a.label}
            variant="pill-secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await Promise.resolve(a.onClick());
              } finally {
                setBusy(false);
              }
            }}
          >
            {a.label}
          </Button>
        ))}
        <Button variant="pill-secondary" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button
          variant={danger ? "pill-danger" : "primary"}
          disabled={busy}
          className={danger ? undefined : "rounded-full"}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
              onCancel();
            } finally {
              setBusy(false);
            }
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </ModalShell>
  );
}

export function AlertModal({
  open,
  title = "Notice",
  message,
  variant = "default",
  onClose,
}: AlertProps) {
  const [copyHint, setCopyHint] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (open) setCopyHint(null);
  }, [open, message]);

  const long = message.length > 280;
  const caution = variant === "caution";
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      role="alertdialog"
      aria-labelledby="alert-title"
      panelClassName={`w-full max-w-md rounded-[var(--radius-modal)] bg-[var(--inset)] p-6 shadow-2xl ${
        caution
          ? "border border-[var(--foreground)]/25 ring-1 ring-[var(--foreground)]/10"
          : "border border-[var(--sidebar-border)]"
      }`}
    >
      <h2 id="alert-title" className="text-lg font-semibold text-[var(--foreground)]">
        {title}
      </h2>
      <div
        className={`mt-2 text-sm text-[var(--muted)] ${long ? "max-h-48 overflow-y-auto rounded-lg border border-[var(--sidebar-border)] bg-[var(--panel)] p-3" : ""}`}
      >
        <p className="whitespace-pre-wrap break-words">{message}</p>
      </div>
      {long ? (
        <div className="mt-2 flex items-center gap-2 text-xs text-[var(--muted)]">
          <button
            type="button"
            className="rounded-lg px-2 py-1 text-[var(--foreground)] ring-1 ring-[var(--sidebar-border)] hover:bg-[var(--surface-hover)]"
            onClick={() => {
              void copyTextToClipboard(message).then(
                () => {
                  setCopyHint("Copied");
                  window.setTimeout(() => setCopyHint(null), 2000);
                },
                () => setCopyHint("Copy failed")
              );
            }}
          >
            Copy full message
          </button>
          {copyHint ? <span>{copyHint}</span> : null}
        </div>
      ) : null}
      <div className="mt-6 flex justify-end">
        <Button variant="primary" className="rounded-xl px-4 py-2" onClick={onClose}>
          OK
        </Button>
      </div>
    </ModalShell>
  );
}
