"use client";

import { Alert } from "flowbite-react";
import { ReactNode } from "react";
import { HiInformationCircle } from "@react-icons/all-files/hi/HiInformationCircle";
import { HiCheckCircle } from "@react-icons/all-files/hi/HiCheckCircle";
import { HiExclamation } from "@react-icons/all-files/hi/HiExclamation";
import { HiX } from "@react-icons/all-files/hi/HiX";

export interface AlertBannerProps {
    type: "warning" | "success" | "info" | "error";
    icon?: string | ReactNode;
    title: string;
    description?: string | ReactNode;
    action?: ReactNode;
    className?: string;
    onDismiss?: () => void;
}

// Map alert types to Flowbite colors
const colorMap = {
    warning: "warning",
    success: "success",
    info: "info",
    error: "failure",
} as const;

// Default icons for each type
const defaultIcons = {
    warning: <HiExclamation className="h-5 w-5" />,
    success: <HiCheckCircle className="h-5 w-5" />,
    info: <HiInformationCircle className="h-5 w-5" />,
    error: <HiX className="h-5 w-5" />,
};

//prettier-ignore
const theme = {
    "base": "flex flex-col gap-2 p-4 text-sm rounded-lg border",
    "borderAccent": "border-t-4",
    "closeButton": {
        "base": "-m-1.5 ml-auto inline-flex h-8 w-8 rounded-lg p-1.5 focus:ring-2",
        "icon": "h-5 w-5",
        "color": {
            "info": "bg-blue-100 text-blue-500 hover:bg-blue-200 focus:ring-blue-400 dark:bg-blue-200 dark:text-blue-600 dark:hover:bg-blue-300",
            "failure": "bg-red-100 text-red-500 hover:bg-red-200 focus:ring-red-400 dark:bg-red-200 dark:text-red-600 dark:hover:bg-red-300",
            "success": "bg-green-100 text-green-500 hover:bg-green-200 focus:ring-green-400 dark:bg-green-200 dark:text-green-600 dark:hover:bg-green-300",
            "warning": "bg-yellow-100 text-yellow-500 hover:bg-yellow-200 focus:ring-yellow-400 dark:bg-yellow-200 dark:text-yellow-600 dark:hover:bg-yellow-300"
        }
    },
    "color": {
        "info": "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-900/20 dark:text-blue-400",
        "failure": "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-400",
        "success": "border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-400",
        "warning": "border-yellow-300 bg-yellow-50 text-yellow-800 dark:border-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-400"
    },
    "icon": "mr-3 inline h-5 w-5 flex-shrink-0",
    "rounded": "rounded-lg",
    "wrapper": "flex items-start"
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
    const displayIcon = icon || defaultIcons[type];
    const isStringIcon = typeof displayIcon === "string";

    return (
        <Alert
            color={colorMap[type]}
            theme={theme}
            className={className}
            onDismiss={onDismiss}
        >
            <div className="flex items-start">
                {/* Icon */}
                <div className="mr-3 flex-shrink-0">
                    {isStringIcon ? (
                        <span className="text-2xl">{displayIcon}</span>
                    ) : (
                        displayIcon
                    )}
                </div>

                {/* Content */}
                <div className="flex-1">
                    <h3 className="font-semibold">{title}</h3>
                    {description && (
                        <div className="mt-1 text-sm opacity-90">
                            {description}
                        </div>
                    )}
                </div>

                {/* Action button */}
                {action && (
                    <div className="ml-4 flex-shrink-0">
                        {action}
                    </div>
                )}
            </div>
        </Alert>
    );
}
