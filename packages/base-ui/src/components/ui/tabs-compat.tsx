"use client";

import * as React from "react";
import { Tabs as ShadcnTabs, TabsList, TabsTrigger, TabsContent } from "./tabs";
import { ScrollableContainer } from "./scrollable-container";
import { cn } from "../../lib/utils";

// Flowbite-compatible API types
export interface TabsRef {
    setActiveTab: (index: number) => void;
}

export interface TabItemProps {
    title: React.ReactNode;
    children: React.ReactNode;
    className?: string;
    disabled?: boolean;
    icon?: React.FC<React.SVGProps<SVGSVGElement>>;
    /** `title` is a link: it becomes the tab itself, instead of a link inside a button. */
    asChild?: boolean;
}

export interface TabsProps
    extends Omit<
        React.ComponentPropsWithoutRef<typeof ShadcnTabs>,
        "children" | "className" | "value" | "onValueChange" | "defaultValue"
    > {
    children: React.ReactNode;
    variant?: "default" | "fullWidth" | "hiddenHeader" | string;
    className?: string;
    value?: string; // Controlled value from parent
    onValueChange?: (value: string) => void; // Change handler from parent
}

// `displayName` of an element type (component function or forwardRef/memo object).
const readDisplayName = (type: unknown): unknown =>
    typeof type === "function" || (typeof type === "object" && type !== null)
        ? Reflect.get(type, "displayName")
        : undefined;

// Extract TabItem children and convert to array
const getTabItems = (children: React.ReactNode): React.ReactElement<TabItemProps>[] => {
    return React.Children.toArray(children).filter(
        (child): child is React.ReactElement<TabItemProps> =>
            React.isValidElement(child) &&
            (readDisplayName(child.type) === "TabItem" ||
                readDisplayName(child.type) === "GenericTabItem"),
    );
};

// Tabs wrapper - provides Flowbite-compatible API using shadcn internally
export const Tabs = React.forwardRef<TabsRef, TabsProps>(
    (
        {
            children,
            variant = "default",
            value,
            onValueChange,
            className = "",
            ...props
        },
        ref,
    ) => {
        const tabItems = getTabItems(children);

        // Variant-based className for TabsList
        const tabsListClassName = cn(
            variant === "fullWidth" && "w-full grid",
            variant === "hiddenHeader" && "hidden",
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
                defaultValue={value || "0"}
                value={value}
                onValueChange={onValueChange}
                className={cn("w-full", className)}
                {...props}
            >
                <ScrollableContainer
                    className={`mb-2 ${variant == "hiddenHeader" && "!hidden"}`}
                    fadeClassName="from-third-dark"
                >
                    <TabsList
                        className={`bg-primary px-1 py-6 ${tabsListClassName}`}
                        style={tabsListStyle}
                    >
                        {tabItems.map((item, index) => (
                            <TabsTrigger
                                key={index}
                                value={String(index)}
                                asChild={item.props.asChild}
                                className={cn(
                                    "w-full data-[state=active]:bg-third data-[state=active]:text-third-text uppercase tracking-wider cursor-pointer px-4 py-2 hover:bg-gray-hover data-[state=inactive]:hover:text-secondary mr-2 last:mr-0",
                                    item.props.className,
                                )}
                            >
                                {item.props.title}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </ScrollableContainer>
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
    },
);
Tabs.displayName = "Tabs";

// TabItem - Just a marker component, actual rendering done by Tabs
export const TabItem: React.FC<TabItemProps> = () => {
    return null;
};
TabItem.displayName = "TabItem";
