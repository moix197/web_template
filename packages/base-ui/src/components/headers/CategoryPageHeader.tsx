import React from "react";
import { TitleLg } from "../titles/Titles";
import { Badge } from "../badges/Badge";
import { Separator } from "../ui/separator";

interface CategoryPageHeaderProps {
    icon?: React.ComponentType<{ size?: number | string; className?: string }>;
    title?: string;
    itemCount?: number | null;
    action?: React.ReactNode;
    className?: string;
}

function CategoryPageHeader({
    icon: Icon,
    title,
    itemCount,
    action,
    className = "",
}: CategoryPageHeaderProps) {
    return (
        <div className={className}>
            <div className="flex justify-between items-center mb-4 min-h-10">
                <div className="flex items-center gap-3">
                    {Icon && (
                        <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-third-dark/15">
                            <Icon size={18} className="text-third-dark" />
                        </div>
                    )}
                    <div className="flex items-center gap-2">
                        <TitleLg as="h1">{title}</TitleLg>
                        {itemCount != null && (
                            <Badge
                                color="gray"
                                className="text-[10px] normal-case"
                            >
                                {itemCount}
                            </Badge>
                        )}
                    </div>
                </div>
                {action && <div className="flex justify-end">{action}</div>}
            </div>
            <Separator className="mb-6 bg-fourth" />
        </div>
    );
}

export { CategoryPageHeader };
export type { CategoryPageHeaderProps };
