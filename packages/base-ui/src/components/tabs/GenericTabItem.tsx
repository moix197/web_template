"use client";

import { TabItem } from "../ui/tabs-compat";
import { ReactNode, FC, SVGProps } from "react";

type GenericTabItemProps = {
    title: ReactNode;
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
GenericTabItem.displayName = "GenericTabItem";
export { GenericTabItem };
