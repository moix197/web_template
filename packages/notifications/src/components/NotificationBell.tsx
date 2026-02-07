"use client";

import React, { useMemo, forwardRef } from "react";
import { FaBell } from "@react-icons/all-files/fa/FaBell";
import { cn } from "@moix197/base-ui/src/lib/utils";

interface NotificationItem {
    _id: string;
    read: boolean;
    [key: string]: any;
}

interface NotificationBellProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    notifications: NotificationItem[];
}

export const NotificationBell = forwardRef<
    HTMLButtonElement,
    NotificationBellProps
>(({ notifications, className, ...props }, ref) => {
    const unreadCount = useMemo(() => {
        return notifications.filter((n) => !n.read).length;
    }, [notifications]);

    return (
        <button
            ref={ref}
            className={cn(
                "relative p-2 text-muted-foreground hover:text-foreground transition-colors cursor-pointer",
                className,
            )}
            aria-label={`Notifications${
                unreadCount > 0 ? ` (${unreadCount} unread)` : ""
            }`}
            {...props}
        >
            <FaBell className="w-5 h-5" />
            {unreadCount > 0 && (
                <span className="absolute top-0 right-0 inline-flex items-center justify-center px-1.5 py-0.5 text-xs font-bold leading-none text-white bg-destructive rounded-full min-w-[18px]">
                    {unreadCount > 99 ? "99+" : unreadCount}
                </span>
            )}
        </button>
    );
});

NotificationBell.displayName = "NotificationBell";
