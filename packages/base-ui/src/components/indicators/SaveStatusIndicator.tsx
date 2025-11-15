"use client";

import React from "react";
import { LoadingCont } from "../loaders/LoadingCont";
import { HiCheck } from "@react-icons/all-files/hi/HiCheck";
import { FaTimes } from "@react-icons/all-files/fa/FaTimes";
import { SolidButton } from "../buttons/GeneralButtons";

export type SaveStatusType = "saving" | "saved" | "error" | "idle" | "modified";

interface SaveStatusIndicatorProps {
    status: SaveStatusType;
    error?: string;
    position?: "absolute" | "relative";
    className?: string;
}

export function SaveStatusIndicator({
    status,
    error,
    position = "absolute",
    className = "",
}: SaveStatusIndicatorProps) {
    // Don't render anything for idle state
    if (status === "idle") {
        return null;
    }

    const positionClass =
        position === "absolute"
            ? "absolute top-1/2 -translate-y-1/2 right-2 z-10"
            : "inline-block";
    const baseClass = `${positionClass} ${className}`;

    // Get status message for screen readers
    const getAriaLabel = () => {
        switch (status) {
            case "saving":
                return "Saving changes...";
            case "saved":
                return "Changes saved successfully";
            case "error":
                return error ? `Error: ${error}` : "Error saving changes";
            case "modified":
                return "Unsaved changes";
            default:
                return "";
        }
    };

    return (
        <div
            className={baseClass}
            role="status"
            aria-live="polite"
            aria-atomic="true"
        >
            {/* Screen reader only text */}
            <span className="sr-only">{getAriaLabel()}</span>

            {/* Visual indicator */}
            {status === "saving" && (
                <LoadingCont isLoading={true} size="sm" color="info" />
            )}

            {status === "saved" && (
                <div className="flex items-center justify-center animate-bounce_in">
                    <HiCheck className="w-5 h-5 text-green-500" />
                </div>
            )}

            {status === "error" && (
                <div className="flex flex-col items-end animate-bounce_in">
                    <FaTimes className="w-4 h-4 text-red-500" />
                    {error && (
                        <span className="text-xs text-red-500 mt-1 whitespace-nowrap">
                            {error}
                        </span>
                    )}
                </div>
            )}

            {status === "modified" && (
                <div className="flex items-center justify-center">
                    <SolidButton
                        className="w-3 h-3 p-0 border-3 border-primary dark:border-fourth outline-1 outline-yellow-500 rounded-full bg-yellow-500 hover:bg-yellow-500"
                        popoverText="Unsaved changes - will auto-save when you unfocus this field"
                    />
                </div>
            )}
        </div>
    );
}
