"use client";

export function Switch({
  checked,
  onClick,
  "aria-label": ariaLabel,
}: {
  checked: boolean;
  onClick: () => void;
  "aria-label"?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onClick}
      className={`settings-switch ${
        checked
          ? "bg-[var(--foreground)]"
          : "bg-[var(--popover)] shadow-[inset_0_0_0_1px_var(--sidebar-border)]"
      }`}
    >
      <span
        className={`settings-switch-thumb ${
          checked
            ? "translate-x-5 bg-[var(--background)] ring-1 ring-[var(--sidebar-border)]/40"
            : "translate-x-0 bg-[var(--surface)] ring-1 ring-[var(--sidebar-border)]"
        }`}
      />
    </button>
  );
}
