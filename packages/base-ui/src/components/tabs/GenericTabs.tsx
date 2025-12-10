"use client";

import { Tabs } from "../ui/tabs-compat";
import { ReactNode } from "react";

type GenericTabsProps = {
    children: ReactNode;
    activeTab?: number;
    onTabChange?: (index: number) => void;
    variant?: "default" | "underline" | "pills";
    className?: string;
    ariaLabel?: string;
};

function GenericTabs({
    children,
    activeTab = 0,
    onTabChange,
    variant = "default",
    className = "",
    ariaLabel = "Tabs",
}: GenericTabsProps) {
    // Convert number-based activeTab to string value for shadcn
    const value = String(activeTab);

    // Convert string value back to number for onTabChange callback
    const handleValueChange = (newValue: string) => {
        if (onTabChange) {
            onTabChange(Number(newValue));
        }
    };

    // Map Flowbite variants to tabs-compat variants
    const mappedVariant = variant === "underline" ? "default" : variant;

    return (
        <Tabs
            value={value}
            onValueChange={handleValueChange}
            variant={mappedVariant}
            className={`w-full ${className}`}
            aria-label={ariaLabel}
        >
            {children}
        </Tabs>
    );
}

export { GenericTabs };
