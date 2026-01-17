"use client";

import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { ReactNode } from "react";
import { Info, CheckCircle, AlertTriangle, AlertCircle, X } from "lucide-react";

export interface AlertBannerProps {
    type: "warning" | "success" | "info" | "error";
    icon?: string | ReactNode;
    title: string;
    description?: string | ReactNode;
    action?: ReactNode;
    className?: string;
    onDismiss?: () => void;
}

// Map alert types to shadcn variants
const variantMap = {
    warning: "warning",
    success: "success",
    info: "info",
    error: "error",
} as const;

// Default icons for each type
const defaultIcons = {
    warning: AlertTriangle,
    success: CheckCircle,
    info: Info,
    error: AlertCircle,
};

export function AlertBanner({
    type,
    icon,
    title,
    description,
    action,
    className = "",
    onDismiss,
}: AlertBannerProps) {
    // Determine the icon to use
    const IconComponent = icon ? null : defaultIcons[type];
    const isStringIcon = typeof icon === "string";
    const isCustomIcon = icon && typeof icon !== "string";

    return (
        <Alert variant={variantMap[type]} className={className}>
            {/* Icon - rendered by Alert's CSS selectors */}
            <div className="flex">
                {IconComponent && <IconComponent className="h-4 w-4" />}
                {isCustomIcon && icon}
                {isStringIcon && <span className="text-2xl">{icon}</span>}

                <div className="flex-1 ml-4">
                    <div>
                        <AlertTitle>{title}</AlertTitle>
                        {description && (
                            <AlertDescription>{description}</AlertDescription>
                        )}
                    </div>

                    {/* Action button */}
                    {action && <div className="flex-shrink-0">{action}</div>}
                </div>
            </div>

            {/* Dismiss button */}
            {onDismiss && (
                <button
                    onClick={onDismiss}
                    className="ml-auto -mr-2 -mt-2 inline-flex h-8 w-8 items-center justify-center rounded-lg opacity-70 hover:opacity-100"
                    aria-label="Dismiss"
                >
                    <X className="h-4 w-4" />
                </button>
            )}
        </Alert>
    );
}
