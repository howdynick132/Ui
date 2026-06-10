"use client";

import { CloseIcon } from "@/components/ui/ComposerIcons";

type ModalCloseButtonProps = {
  placement: "floating" | "inline";
  onClick: () => void;
  label?: string;
  className?: string;
};

export function ModalCloseButton({
  placement,
  onClick,
  label = "Close",
  className = "",
}: ModalCloseButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`modal-close-btn modal-close-btn--${placement} ${className}`.trim()}
    >
      <CloseIcon />
    </button>
  );
}
