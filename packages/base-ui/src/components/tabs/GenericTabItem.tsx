"use client";

import { TabItem } from "flowbite-react";
import { ReactNode, FC, SVGProps } from "react";

type GenericTabItemProps = {
    title: string;
    children: ReactNode;
    className?: string;
    disabled?: boolean;
    icon?: FC<SVGProps<SVGSVGElement>>;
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
            {...(icon && { icon })}
        >
            {children}
        </TabItem>
    );
}

export { GenericTabItem };
