"use client";

import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { cn } from "../../lib/utils";
import { ReactNode } from "react";
import { Info, CheckCircle, AlertTriangle, AlertCircle } from "lucide-react";
import { CloseButton } from "../buttons/CloseButton";
import { uiStrings, useLocale } from "@moix197/i18n";

export interface AlertBannerProps {
    type: "warning" | "success" | "info" | "error";
    icon?: string | ReactNode;
    title: string;
    description?: string | ReactNode;
    action?: ReactNode;
    className?: string;
    onDismiss?: () => void;
}

const variantMap = {
    warning: "warning",
    success: "success",
    info: "info",
    error: "error",
} as const;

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
    const { locale } = useLocale();
    const IconComponent = icon ? null : defaultIcons[type];
    const isStringIcon = typeof icon === "string";
    const isCustomIcon = icon && typeof icon !== "string";

    return (
        <Alert variant={variantMap[type]} className={cn("relative", className)}>
            {onDismiss && (
                <div className="absolute top-1 right-1">
                    <CloseButton
                        onClick={onDismiss}
                        label={uiStrings.common.dismiss[locale]}
                        size="sm"
                        variant="ghost"
                    />
                </div>
            )}

            <div
                className={cn(
                    "flex flex-col gap-3 sm:flex-row sm:items-center",
                    onDismiss && "pr-12"
                )}
            >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                    {IconComponent && (
                        <IconComponent className="mt-0.5 h-5 w-5 flex-shrink-0" />
                    )}
                    {isCustomIcon && (
                        <div className="mt-0.5 flex-shrink-0">{icon}</div>
                    )}
                    {isStringIcon && (
                        <span className="flex-shrink-0 text-2xl leading-none">
                            {icon}
                        </span>
                    )}

                    <div className="min-w-0 flex-1">
                        <AlertTitle>{title}</AlertTitle>
                        {description && (
                            <AlertDescription>{description}</AlertDescription>
                        )}
                    </div>
                </div>

                {action && <div className="flex-shrink-0">{action}</div>}
            </div>
        </Alert>
    );
}
