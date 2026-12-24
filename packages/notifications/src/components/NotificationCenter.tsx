"use client";

import React from "react";
import {
    Popover,
    PopoverTrigger,
    PopoverContent,
} from "@moix197/base-ui";
import { NotificationBell } from "./NotificationBell";
import { NotificationDropdown } from "./NotificationDropdown";

interface NotificationItem {
    _id: string;
    title: string;
    message: string;
    type: "info" | "success" | "warning" | "error";
    priority: "low" | "normal" | "high";
    read: boolean;
    createdAt: string;
    senderDisplay?: {
        name?: string;
        email?: string;
    };
    relatedItem?: {
        category: string;
        itemId: string;
        itemTitle?: string;
    };
}

interface NotificationCenterProps {
    notifications: NotificationItem[];
    activeTenantId: string;
    tenantSlug?: string;
    onRefresh?: () => void;
    /** Whether the person's role may delete notifications; without it the button is not shown. Default: true. */
    canDelete?: boolean;
}

export function NotificationCenter({
    notifications,
    activeTenantId,
    tenantSlug,
    onRefresh,
    canDelete,
}: NotificationCenterProps) {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <NotificationBell notifications={notifications} />
            </PopoverTrigger>
            <PopoverContent
                align="end"
                sideOffset={8}
                className="w-[400px] max-w-[calc(100vw-2rem)] p-0"
            >
                <NotificationDropdown
                    notifications={notifications}
                    activeTenantId={activeTenantId}
                    tenantSlug={tenantSlug}
                    onRefresh={onRefresh}
                    canDelete={canDelete}
                />
            </PopoverContent>
        </Popover>
    );
}
