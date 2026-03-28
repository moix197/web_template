import * as React from "react";
import { Badge as ShadcnBadge } from "../ui/badge";

interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
    color?:
        | "default"
        | "gray"
        | "success"
        | "completed"
        | "warning"
        | "failure"
        | "info"
        | "pink"
        | "secondary"
        | "destructive"
        | "outline";
    size?: "xs" | "sm" | "md" | "lg"; // For future compatibility
    variant?: string; // Allow direct variant override
    children: React.ReactNode;
}

export function Badge({
    color = "default",
    size,
    variant,
    className,
    children,
    ...props
}: BadgeProps) {
    // Map Flowbite 'color' prop to shadcn 'variant' prop
    const badgeVariant = variant || color;

    return (
        <ShadcnBadge
            variant={badgeVariant as any}
            className={className}
            {...props}
        >
            {children}
        </ShadcnBadge>
    );
}
