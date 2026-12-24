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
    /** Called with `true` as soon as notifications are marked read, and with `false` when saving them failed (some may be saved). */
    onReadChange?: (ids: string[], read: boolean) => void;
    /** Called once a notification is deleted. */
    onDeleted?: (id: string) => void;
}

export function NotificationCenter({
    notifications,
    activeTenantId,
    tenantSlug,
    onRefresh,
    canDelete,
    onReadChange,
    onDeleted,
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
                    onReadChange={onReadChange}
                    onDeleted={onDeleted}
                />
            </PopoverContent>
        </Popover>
    );
}
