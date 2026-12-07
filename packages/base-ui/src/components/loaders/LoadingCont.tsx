import React from "react";
import { Spinner } from "../ui/spinner";
import { cn } from "../../lib/utils";

// Map size variants to Tailwind classes
const sizeMap = {
    xs: "h-3 w-3",
    sm: "h-4 w-4",
    md: "h-6 w-6",
    lg: "h-8 w-8",
    xl: "h-10 w-10",
};

// Map color variants to Tailwind classes (matching existing theme)
const colorMap = {
    default: "text-primary-600",
    failure: "text-red-600",
    gray: "text-gray-600 dark:text-gray-300",
    third: "text-third",
    info: "text-cyan-600",
    pink: "text-pink-600",
    purple: "text-purple-600",
    secondary: "text-secondary",
    success: "text-green-500",
    warning: "text-yellow-400",
};

export interface LoadingContProps {
    className?: string;
    children?: React.ReactNode;
    isLoading: boolean;
    size?: "xs" | "sm" | "md" | "lg" | "xl";
    color?:
        | "info"
        | "success"
        | "failure"
        | "warning"
        | "pink"
        | "purple"
        | "default"
        | "gray"
        | "third"
        | "secondary";
}

function LoadingCont({
    className,
    children,
    isLoading = false,
    size = "md",
    color = "secondary",
}: LoadingContProps) {
    return (
        <>
            {isLoading ? (
                <div
                    className={cn(
                        "flex items-center justify-center",
                        className
                    )}
                >
                    <Spinner className={cn(sizeMap[size], colorMap[color])} />
                </div>
            ) : (
                children && children
            )}
        </>
    );
}

export { LoadingCont };
