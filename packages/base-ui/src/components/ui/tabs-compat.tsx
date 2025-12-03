"use client";

import * as React from "react";
import {
    Tabs as ShadcnTabs,
    TabsList,
    TabsTrigger,
    TabsContent,
} from "./tabs";
import { cn } from "../../lib/utils";

// Flowbite-compatible API types
export interface TabsRef {
    setActiveTab: (index: number) => void;
}

export interface TabItemProps {
    title: React.ReactNode;
    children: React.ReactNode;
    className?: string;
    [key: string]: any;
}

export interface TabsProps {
    children: React.ReactNode;
    variant?: "default" | "fullWidth" | "hiddenHeader" | string;
    className?: string;
    [key: string]: any;
}

// Extract TabItem children and convert to array
const getTabItems = (children: React.ReactNode): React.ReactElement[] => {
    return React.Children.toArray(children).filter(
        (child): child is React.ReactElement =>
            React.isValidElement(child) &&
            (child.type as any)?.displayName === "TabItem"
    );
};

// Tabs wrapper - provides Flowbite-compatible API using shadcn internally
export const Tabs = React.forwardRef<TabsRef, TabsProps>(
    ({ children, variant = "default", className = "", ...props }, ref) => {
        const tabItems = getTabItems(children);
        const [activeTab, setActiveTab] = React.useState(0);

        // Expose setActiveTab via ref (Flowbite compatibility)
        React.useImperativeHandle(ref, () => ({
            setActiveTab: (index: number) => {
                if (index >= 0 && index < tabItems.length) {
                    setActiveTab(index);
                }
            },
        }));

        // Variant-based className for TabsList
        const tabsListClassName = cn(
            variant === "fullWidth" && "w-full grid",
            variant === "hiddenHeader" && "hidden"
        );

        // Style TabsList grid based on number of tabs for fullWidth
        const tabsListStyle =
            variant === "fullWidth"
                ? {
                      gridTemplateColumns: `repeat(${tabItems.length}, minmax(0, 1fr))`,
                  }
                : undefined;

        return (
            <ShadcnTabs
                value={String(activeTab)}
                onValueChange={(v) => setActiveTab(Number(v))}
                className={cn("w-full", className)}
                {...props}
            >
                <TabsList className={tabsListClassName} style={tabsListStyle}>
                    {tabItems.map((item, index) => (
                        <TabsTrigger
                            key={index}
                            value={String(index)}
                            className={cn(
                                variant === "fullWidth" &&
                                    "w-full data-[state=active]:bg-blue-600 data-[state=active]:text-white",
                                item.props.className
                            )}
                        >
                            {item.props.title}
                        </TabsTrigger>
                    ))}
                </TabsList>
                {tabItems.map((item, index) => (
                    <TabsContent
                        key={index}
                        value={String(index)}
                        className={cn("w-full", item.props.className)}
                    >
                        {item.props.children}
                    </TabsContent>
                ))}
            </ShadcnTabs>
        );
    }
);
Tabs.displayName = "Tabs";

// TabItem - Just a marker component, actual rendering done by Tabs
export const TabItem: React.FC<TabItemProps> = () => {
    return null;
};
TabItem.displayName = "TabItem";
