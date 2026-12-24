import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/shared/lib/utils";

export const buttonVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border text-sm font-medium transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "border-primary bg-primary font-semibold text-primary-foreground shadow-xs hover:border-accent hover:bg-accent",
        outline: "border-input bg-card text-foreground shadow-xs hover:border-muted-foreground/40 hover:bg-muted-soft",
        ghost: "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
        destructive: "border-destructive-border bg-card text-destructive shadow-xs hover:bg-destructive-soft",
      },
      size: {
        default: "min-h-9 px-3.5 py-1.5",
        sm: "min-h-8 px-2.5 py-1 text-[13px]",
        icon: "min-h-8 min-w-8 p-1",
      },
    },
    defaultVariants: { variant: "outline", size: "default" },
  },
);

export function Button({ className, variant, size, type = "button", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...p} />;
}
