"use client";

import * as React from "react";

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "pill-secondary" | "pill-danger";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "settings-button settings-button-primary",
  secondary: "settings-button settings-button-secondary",
  danger: "settings-button button-danger",
  ghost: "rounded-xl px-4 py-2 text-sm text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] disabled:opacity-40",
  "pill-secondary":
    "rounded-full bg-[var(--surface-hover)] px-4 py-2 text-sm font-medium text-[var(--foreground)] ring-1 ring-[var(--sidebar-border)] hover:bg-[var(--surface)] disabled:opacity-40",
  "pill-danger":
    "rounded-full px-4 py-2 text-sm font-semibold button-danger disabled:opacity-40",
};

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
};

export function Button({ variant = "primary", className = "", ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={`${VARIANT[variant]} disabled:cursor-not-allowed ${className}`}
      {...props}
    />
  );
}
