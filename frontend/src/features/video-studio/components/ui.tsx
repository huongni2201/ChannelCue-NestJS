import type { AnchorHTMLAttributes, ComponentProps, HTMLAttributes, ReactNode } from "react";
import { Alert as BaseAlert } from "@/shared/ui/alert";
import { Badge, type BadgeProps } from "@/shared/ui/badge";
import { Button as BaseButton, buttonVariants } from "@/shared/ui/button";
import { Card as BaseCard } from "@/shared/ui/card";
import { Switch as BaseSwitch } from "@/shared/ui/input";
import { cn } from "@/shared/lib/utils";
import { Icon } from "./icons";

// Studio dùng chung bộ UI của dashboard (shared/ui); file này chỉ thêm vài biến thể riêng của studio.
export { Badge, cn };
export type BadgeVariant = NonNullable<BadgeProps["variant"]>;

type ButtonProps = ComponentProps<typeof BaseButton>;

// `ccBtn` là móc để style.css chỉnh nút trong vài khung đặc thù (refVideoItem, pipeItem).
export const Button = ({ className, ...props }: ButtonProps) => <BaseButton className={cn("ccBtn", className)} {...props} />;

export function LinkButton({ variant = "default", size, className, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & Pick<ButtonProps, "variant" | "size">) {
  return <a className={cn(buttonVariants({ variant, size }), "no-underline", className)} {...props} />;
}

export type AlertVariant = "error" | "warning" | "info" | "success";

export function Alert({ variant = "info", className, children, ...props }: HTMLAttributes<HTMLDivElement> & { variant?: AlertVariant }) {
  const iconName = variant === "error" || variant === "warning" ? "alert" : variant === "success" ? "check" : "info";
  return (
    <BaseAlert
      variant={variant}
      role={variant === "error" ? "alert" : "status"}
      aria-live={variant === "error" ? "assertive" : "polite"}
      className={cn("my-0 flex items-start gap-2", className)}
      {...props}
    >
      <Icon name={iconName} size={16} className="mt-0.5 flex-none" />
      <div className="min-w-0 flex-1">{children}</div>
    </BaseAlert>
  );
}

export const Card = ({ className, ...props }: ComponentProps<typeof BaseCard>) => <BaseCard className={cn("grid content-start gap-3.5", className)} {...props} />;

/** Công tắc bật/tắt có tiêu đề và mô tả phụ, đóng khung thành một dòng. */
export function Switch({ checked, onChange, disabled, children, description, className }: {
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
  description?: ReactNode;
  className?: string;
}) {
  return (
    <BaseSwitch checked={checked} onChange={onChange} disabled={disabled} className={cn("rounded-lg border bg-card px-3 py-2.5 transition-colors", !disabled && "hover:bg-muted", className)}>
      <span className="grid gap-0.5">
        <span className="text-[13px] font-medium">{children}</span>
        {description && <span className="text-xs text-muted-foreground">{description}</span>}
      </span>
    </BaseSwitch>
  );
}

export function SectionHeader({ title, description, actions, as: Heading = "h2" }: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  as?: "h2" | "h3";
}) {
  return (
    <div className="ccSectionHead">
      <div className="ccSectionTitles">
        <Heading className={Heading === "h2" ? "ccH2" : "ccH3"}>{title}</Heading>
        {description && <p className="ccMuted">{description}</p>}
      </div>
      {actions && <div className="ccActions">{actions}</div>}
    </div>
  );
}
