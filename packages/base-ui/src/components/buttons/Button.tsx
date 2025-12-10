"use client";

import * as React from "react";
import { Button as ShadcnButton } from "../ui/button";
import { cn } from "../../lib/utils";

// Flowbite-compatible Button wrapper
export interface ButtonProps
    extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?:
        | "default"
        | "destructive"
        | "outline"
        | "secondary"
        | "ghost"
        | "link";
    size?: "default" | "sm" | "lg" | "icon" | string; // Accept any string for Flowbite compatibility
    color?: string; // Accept color prop (ignored, for Flowbite compatibility)
    asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className, variant, size, color, ...props }, ref) => {
        // Map size to shadcn variants, or use default
        const mappedSize =
            size === "sm" || size === "lg" || size === "icon"
                ? size
                : "default";

        return (
            <ShadcnButton
                className={cn(className)}
                variant={variant}
                size={mappedSize as "default" | "sm" | "lg" | "icon"}
                ref={ref}
                {...props}
            />
        );
    }
);

Button.displayName = "Button";
