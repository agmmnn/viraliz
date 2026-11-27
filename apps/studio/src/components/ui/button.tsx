import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "tactile-press inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer select-none",
  {
    variants: {
      variant: {
        default:
          "bg-gradient-to-b from-zinc-900 to-zinc-950 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_1px_3px_rgba(0,0,0,0.22)] hover:from-zinc-800 hover:to-zinc-900 dark:from-zinc-50 dark:to-zinc-200 dark:text-zinc-950 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_3px_rgba(0,0,0,0.45)] dark:hover:from-white dark:hover:to-zinc-100",
        secondary:
          "bg-gradient-to-b from-white to-zinc-100/90 text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_0_0_1px_rgba(15,15,25,0.09),0_1px_2px_rgba(15,15,25,0.06)] hover:from-white hover:to-zinc-200/70 dark:from-zinc-800/90 dark:to-zinc-900/95 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.09),0_0_0_1px_rgba(255,255,255,0.08)] dark:hover:from-zinc-700/90 dark:hover:to-zinc-800/95",
        ghost:
          "text-muted-foreground hover:bg-[var(--tint-hover)] hover:text-foreground",
        outline:
          "bg-white/60 text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_0_0_1px_rgba(15,15,25,0.1)] hover:bg-white dark:bg-white/[0.025] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_0_0_1px_rgba(255,255,255,0.09)] dark:hover:bg-white/[0.06]",
        destructive:
          "bg-red-500/12 text-red-600 shadow-[0_0_0_1px_rgba(220,38,38,0.22)] hover:bg-red-500/20 dark:bg-destructive/15 dark:text-red-400 dark:shadow-[inset_0_1px_0_rgba(255,120,120,0.12),0_0_0_1px_rgba(229,72,77,0.28)] dark:hover:bg-destructive/25",
      },
      size: {
        default: "h-10 px-4",
        sm: "h-9 px-3.5 text-[13px]",
        lg: "h-11 px-5 text-[15px]",
        icon: "size-10",
        "icon-sm": "size-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
