import * as SliderPrimitive from "@radix-ui/react-slider";
import * as React from "react";
import { cn } from "@/lib/utils";

export const Slider = React.forwardRef<
  React.ComponentRef<typeof SliderPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SliderPrimitive.Root
    ref={ref}
    className={cn("relative flex w-full touch-none select-none items-center py-2", className)}
    {...props}
  >
    <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-zinc-900/12 dark:bg-white/[0.12]">
      <SliderPrimitive.Range className="absolute h-full bg-zinc-900 dark:bg-zinc-200" />
    </SliderPrimitive.Track>
    <SliderPrimitive.Thumb className="tactile-hover-scale block size-4 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.28),0_0_0_1px_rgba(15,15,25,0.18)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-grab active:cursor-grabbing dark:shadow-[0_1px_4px_rgba(0,0,0,0.6),0_0_0_1px_rgba(255,255,255,0.4)]" />
  </SliderPrimitive.Root>
));
Slider.displayName = "Slider";
