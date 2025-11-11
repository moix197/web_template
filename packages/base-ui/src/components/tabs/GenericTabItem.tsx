"use client";

import { TabItem, Tabs } from "flowbite-react";
import { ReactNode } from "react";

type GenericTabItemProps = {
    title: string;
    children: ReactNode;
    className?: string;
    disabled?: boolean;
    icon?: React.ReactNode;
};

function GenericTabItem({
    title,
    children,
    className = "",
    disabled = false,
    icon,
}: GenericTabItemProps) {
    return (
        <TabItem
            title={title}
            className={className}
            disabled={disabled}
            icon={icon}
        >
            {children}
        </TabItem>
    );
}

export { GenericTabItem };
