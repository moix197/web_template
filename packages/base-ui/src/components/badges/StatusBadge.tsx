import * as React from "react";
import { Badge } from "./Badge";
import { getStatusBadgeColor } from "../../utils/statusColorMap";

interface StatusBadgeProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "color"> {
    status: string;
    size?: "xs" | "sm" | "md" | "lg";
    prefix?: string;
    children?: React.ReactNode;
}

export function StatusBadge({
    status,
    size,
    prefix,
    children,
    ...props
}: StatusBadgeProps) {
    const color = getStatusBadgeColor(String(status || ""));

    return (
        <Badge size={size} color={color} {...props}>
            {prefix}{children ?? status}
        </Badge>
    );
}
