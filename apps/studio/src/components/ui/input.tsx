import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, autoComplete = "off", ...props }, ref) => (
    <input
      type={type}
      autoComplete={autoComplete}
      className={cn(
        "surface-well flex h-8 w-full rounded-lg px-2.5 text-[13px] text-foreground selection:bg-sky-500/30 selection:text-zinc-950 dark:selection:bg-sky-400/40 dark:selection:text-white placeholder:text-muted-foreground/65 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      ref={ref}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    className={cn(
      "surface-well flex min-h-[82px] w-full resize-y rounded-lg px-2.5 py-2 text-[13px] leading-relaxed text-foreground selection:bg-sky-500/30 selection:text-zinc-950 dark:selection:bg-sky-400/40 dark:selection:text-white placeholder:text-muted-foreground/65 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    ref={ref}
    {...props}
  />
));
Textarea.displayName = "Textarea";
