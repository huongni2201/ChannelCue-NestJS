import type { AnchorHTMLAttributes, ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { Icon } from "./icons";

export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

export type ButtonVariant = "default" | "outline" | "ghost" | "destructive";
export type ButtonSize = "default" | "sm" | "icon";

export function buttonClass(variant: ButtonVariant = "outline", size: ButtonSize = "default", extra?: string) {
  return cn("ccBtn", `ccBtn--v-${variant}`, `ccBtn--s-${size}`, extra);
}

export function Button({
  variant = "outline",
  size = "default",
  type = "button",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />;
}

export function LinkButton({
  variant = "default",
  size = "default",
  className,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <a className={buttonClass(variant, size, className)} {...props} />;
}

export type BadgeVariant = "default" | "ok" | "error" | "info" | "warn";

export function Badge({
  variant = "default",
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant }) {
  return <span className={cn("ccBadge", `ccBadge--${variant}`, className)} {...props} />;
}

export type AlertVariant = "error" | "warning" | "info" | "success";

export function Alert({
  variant = "info",
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { variant?: AlertVariant }) {
  const iconName = variant === "error" || variant === "warning" ? "alert" : variant === "success" ? "check" : "info";
  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      aria-live={variant === "error" ? "assertive" : "polite"}
      className={cn("ccAlert", `ccAlert--${variant}`, className)}
      {...props}
    >
      <Icon name={iconName} size={16} className="ccAlertIcon" />
      <div className="ccAlertBody">{children}</div>
    </div>
  );
}

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <section className={cn("ccCard", className)} {...props} />;
}

/** Accessible toggle switch matching Dashboard's Switch component. */
export function Switch({
  checked,
  onChange,
  disabled,
  children,
  description,
  className,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
  description?: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("ccSwitchRow", disabled && "isDisabled", className)}>
      <span className="ccSwitchLabel">
        <span className="ccSwitchTitle">{children}</span>
        {description && <span className="ccSwitchDesc">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("ccSwitch", checked && "isChecked")}
      >
        <span className="ccSwitchThumb" />
      </button>
    </label>
  );
}

export function SectionHeader({
  title,
  description,
  actions,
  as = "h2",
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  as?: "h2" | "h3";
}) {
  const Heading = as;
  return (
    <div className="ccSectionHead">
      <div className="ccSectionTitles">
        <Heading className={as === "h2" ? "ccH2" : "ccH3"}>{title}</Heading>
        {description && <p className="ccMuted">{description}</p>}
      </div>
      {actions && <div className="ccActions">{actions}</div>}
    </div>
  );
}
