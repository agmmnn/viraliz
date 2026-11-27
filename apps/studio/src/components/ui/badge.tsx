import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium tracking-tight transition-colors select-none tabular-nums",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--tint-hover)] text-foreground shadow-[0_0_0_1px_var(--border)]",
        secondary:
          "bg-[var(--tint-subtle)] text-muted-foreground shadow-[0_0_0_1px_var(--border)]",
        success:
          "bg-emerald-500/12 text-emerald-700 shadow-[0_0_0_1px_rgba(16,185,129,0.26)] dark:text-emerald-300 dark:shadow-[inset_0_1px_0_rgba(52,211,153,0.18),0_0_0_1px_rgba(16,185,129,0.28)]",
        warning:
          "bg-amber-500/14 text-amber-800 shadow-[0_0_0_1px_rgba(217,119,6,0.28)] dark:bg-amber-500/12 dark:text-amber-300 dark:shadow-[inset_0_1px_0_rgba(251,191,36,0.16),0_0_0_1px_rgba(245,158,11,0.28)]",
        destructive:
          "bg-red-500/12 text-red-700 shadow-[0_0_0_1px_rgba(220,38,38,0.26)] dark:text-red-300 dark:shadow-[inset_0_1px_0_rgba(248,113,113,0.16),0_0_0_1px_rgba(239,68,68,0.28)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
