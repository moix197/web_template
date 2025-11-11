"use client";

import { Tabs, TabsProps } from "flowbite-react";
import { ReactNode } from "react";

type GenericTabsProps = {
    children: ReactNode;
    activeTab?: number;
    onTabChange?: (index: number) => void;
    variant?: "default" | "underline" | "pills";
    className?: string;
    ariaLabel?: string;
};

//prettier-ignore
const theme = {
    "base": "flex flex-col gap-2",
    "tablist": {
        "base": "flex text-center",
        "variant": {
            "default": "flex-wrap border-b border-gray-200 dark:border-gray-700",
            "underline": "-mb-px flex-wrap border-b border-gray-200 dark:border-gray-700",
            "pills": "flex-wrap space-x-2 text-sm font-medium text-gray-500 dark:text-gray-400"
        },
        "tabitem": {
            "base": "cursor-pointer flex items-center justify-center rounded-t-lg p-4 text-sm font-medium first:ml-0 focus:outline-none disabled:cursor-not-allowed disabled:text-gray-400 disabled:dark:text-gray-500",
            "variant": {
                "default": {
                    "base": "rounded-t-lg",
                    "active": {
                        "on": "bg-gray-100 text-cyan-600 dark:bg-gray-800 dark:text-cyan-500",
                        "off": "text-gray-500 hover:bg-gray-50 hover:text-gray-600 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                    }
                },
                "underline": {
                    "base": "rounded-t-lg",
                    "active": {
                        "on": "active rounded-t-lg border-b-2 border-cyan-600 text-cyan-600 dark:border-cyan-500 dark:text-cyan-500",
                        "off": "border-b-2 border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-600 dark:text-gray-400 dark:hover:text-gray-300"
                    }
                },
                "pills": {
                    "base": "",
                    "active": {
                        "on": "rounded-lg bg-cyan-600 text-white",
                        "off": "rounded-lg hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-gray-800 dark:hover:text-white"
                    }
                }
            },
            "icon": "mr-2 h-5 w-5"
        }
    },
    "tabitemcontainer": {
        "base": "",
        "variant": {
            "default": "",
            "underline": "",
            "pills": ""
        }
    },
    "tabpanel": "py-3"
};

function GenericTabs({
    children,
    activeTab,
    onTabChange,
    variant = "default",
    className = "",
    ariaLabel = "Tabs",
}: GenericTabsProps) {
    const tabsProps: Partial<TabsProps> = {
        theme,
        "aria-label": ariaLabel,
        variant,
        className: `w-full ${className}`,
    };

    if (onTabChange) {
        tabsProps.onActiveTabChange = onTabChange;
    }

    return <Tabs {...tabsProps}>{children}</Tabs>;
}

export { GenericTabs };
