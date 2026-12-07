import * as React from "react";
import { Badge as ShadcnBadge } from "../ui/badge";

type BadgeVariant = NonNullable<React.ComponentProps<typeof ShadcnBadge>["variant"]>;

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
    variant?: BadgeVariant; // Allow direct variant override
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
            variant={badgeVariant}
            className={className}
            {...props}
        >
            {children}
        </ShadcnBadge>
    );
}
