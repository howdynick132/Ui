"use client";

import { Switch } from "@/components/ui/Switch";
import { SettingsDropdown, type SettingsDropdownOption } from "@/components/settings/SettingsDropdown";

export { SettingsDropdown, type SettingsDropdownOption };

export function SettingsRow({
  label,
  description,
  children,
  align = "center",
}: {
  label: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  align?: "center" | "start";
}) {
  return (
    <div className={`settings-row ${align === "start" ? "items-start" : ""}`}>
      <div className="min-w-0">
        <div className="settings-label">{label}</div>
        {description ? <div className="settings-help">{description}</div> : null}
      </div>
      <div className="settings-row-action">{children}</div>
    </div>
  );
}

export function SettingsSwitch({
  checked,
  onClick,
  disabled,
  label = "Toggle setting",
}: {
  checked: boolean;
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <Switch
      checked={checked}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
    />
  );
}

/** @deprecated Use SettingsDropdown */
export function SettingsSelect<T extends string>(props: {
  value: T;
  options: SettingsDropdownOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel?: string;
  menuMinWidth?: number;
  menuMaxHeight?: number;
}) {
  return (
    <SettingsDropdown
      {...props}
      ariaLabel={props.ariaLabel ?? "Select option"}
    />
  );
}

export function SettingsSegmentedControl<T extends string>({
  value,
  options,
  onChange,
  disabled,
  ariaLabel,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`settings-segmented ${disabled ? "settings-segmented-disabled" : ""}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(opt.value)}
            className={`settings-segmented-option ${active ? "settings-segmented-option-active" : ""}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function SettingsDangerButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="settings-button settings-button-secondary text-[var(--error-fg)]"
    >
      {children}
    </button>
  );
}

export function SettingsSectionHeader({ title }: { title: string }) {
  return <h2 className="settings-panel-title">{title}</h2>;
}

export function SettingsSectionBody({ children }: { children: React.ReactNode }) {
  return <div className="mt-6">{children}</div>;
}
