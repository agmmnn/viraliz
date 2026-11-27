import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import type * as React from "react";
import { cn } from "@/lib/utils";

export interface AppIconProps extends Omit<React.SVGProps<SVGSVGElement>, "color"> {
  icon: IconSvgElement;
  size?: number | string;
  strokeWidth?: number;
}

export function Icon({
  icon,
  size = 16,
  strokeWidth = 1.75,
  className,
  ...props
}: AppIconProps) {
  return (
    <HugeiconsIcon
      icon={icon}
      size={size}
      strokeWidth={strokeWidth}
      color="currentColor"
      className={cn("shrink-0", className)}
      {...props}
    />
  );
}
