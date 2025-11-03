"use client";

import { useMemo } from "react";
import { FaBell } from "@react-icons/all-files/fa/FaBell";

interface NotificationItem {
    _id: string;
    read: boolean;
    [key: string]: any;
}

interface NotificationBellProps {
    notifications: NotificationItem[];
    onOpenDropdown?: () => void;
}

export function NotificationBell({
    notifications,
    onOpenDropdown,
}: NotificationBellProps) {
    // Calculate unread count from notifications
    const unreadCount = useMemo(() => {
        return notifications.filter((n) => !n.read).length;
    }, [notifications]);

    return (
        <button
            onClick={onOpenDropdown}
            className="relative p-2 text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200 transition-colors cursor-pointer"
            aria-label={`Notifications${
                unreadCount > 0 ? ` (${unreadCount} unread)` : ""
            }`}
        >
            <FaBell className="w-5 h-5" />
            {unreadCount > 0 && (
                <span className="absolute top-0 right-0 inline-flex items-center justify-center px-2 py-1 text-xs font-bold leading-none text-secondary bg-red-600 rounded-full">
                    {unreadCount > 99 ? "99+" : unreadCount}
                </span>
            )}
        </button>
    );
}
