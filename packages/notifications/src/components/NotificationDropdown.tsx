"use client";

import React from "react";
import { FaTimes } from "@react-icons/all-files/fa/FaTimes";
import { FaCheckCircle } from "@react-icons/all-files/fa/FaCheckCircle";
import { FaInfoCircle } from "@react-icons/all-files/fa/FaInfoCircle";
import { FaExclamationTriangle } from "@react-icons/all-files/fa/FaExclamationTriangle";
import { FaTimesCircle } from "@react-icons/all-files/fa/FaTimesCircle";
import { useRouter } from "next/navigation";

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

interface NotificationDropdownProps {
    notifications: NotificationItem[];
    activeTenantId: string;
    tenantSlug?: string;
    onClose: () => void;
    onRefresh?: () => void;
}

export function NotificationDropdown({
    notifications,
    activeTenantId,
    tenantSlug,
    onClose,
    onRefresh,
}: NotificationDropdownProps) {
    const router = useRouter();

    // Mark notification as read
    const markAsRead = async (notificationId: string) => {
        try {
            const response = await fetch("/api/update", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    category: "notifications",
                    id: notificationId,
                    data: {
                        read: true,
                        readAt: new Date().toISOString(),
                    },
                    activeTenant: { _id: activeTenantId },
                }),
            });

            if (response.ok) {
                // Refresh notifications from parent (if provided)
                // Otherwise, websocket will update automatically via RealtimeDashboardBridge
                onRefresh?.();
            }
        } catch (error) {
            console.error("Error marking notification as read:", error);
        }
    };

    // Handle notification click - mark as read and navigate
    const handleNotificationClick = async (notification: NotificationItem) => {
        // Mark as read
        if (!notification.read) {
            await markAsRead(notification._id);
        }

        // Navigate to related item if available
        if (notification.relatedItem && tenantSlug) {
            const url = `/dashboard/${tenantSlug}/${notification.relatedItem.category}/${notification.relatedItem.itemId}`;
            router.push(url);
            onClose();
        }
    };

    // Delete notification
    const deleteNotification = async (
        notificationId: string,
        e: React.MouseEvent
    ) => {
        e.stopPropagation(); // Prevent notification click

        try {
            const response = await fetch("/api/delete", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    category: "notifications",
                    id: notificationId,
                    activeTenant: { _id: activeTenantId },
                }),
            });

            if (response.ok) {
                // Refresh notifications from parent (if provided)
                // Otherwise, websocket will update automatically via RealtimeDashboardBridge
                onRefresh?.();
            }
        } catch (error) {
            console.error("Error deleting notification:", error);
        }
    };

    const getTypeIcon = (type: string) => {
        switch (type) {
            case "success":
                return <FaCheckCircle className="text-green-500" />;
            case "warning":
                return <FaExclamationTriangle className="text-yellow-500" />;
            case "error":
                return <FaTimesCircle className="text-red-500" />;
            default:
                return <FaInfoCircle className="text-blue-500" />;
        }
    };

    const getTimeAgo = (dateString: string) => {
        const date = new Date(dateString);
        const now = new Date();
        const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);

        if (seconds < 60) return "Just now";
        if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
        if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
        return `${Math.floor(seconds / 86400)}d ago`;
    };

    return (
        <div className="absolute right-0 mt-2 w-96 bg-primary rounded-lg shadow-lg border border-gray-200 dark:border-gray-700 z-50">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-secondary">
                    Notifications
                </h3>
                <button
                    onClick={onClose}
                    className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                    aria-label="Close notifications"
                >
                    <FaTimes />
                </button>
            </div>

            {/* Notifications List */}
            <div className="max-h-96 overflow-y-auto">
                {notifications.length === 0 ? (
                    <div className="p-8 text-center text-gray-500">
                        No notifications yet
                    </div>
                ) : (
                    notifications.map((notification) => (
                        <div
                            key={notification._id}
                            onClick={() =>
                                handleNotificationClick(notification)
                            }
                            className={`p-4 border-b border-gray-100 dark:border-gray-700 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors ${
                                !notification.read
                                    ? "bg-blue-50 dark:bg-blue-900/20"
                                    : ""
                            }`}
                        >
                            <div className="flex items-start gap-3">
                                <div className="flex-shrink-0 mt-1">
                                    {getTypeIcon(notification.type)}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-start justify-between">
                                        <h4 className="text-sm font-semibold text-gray-900 dark:text-secondary">
                                            {notification.title}
                                        </h4>
                                        <button
                                            onClick={(e) =>
                                                deleteNotification(
                                                    notification._id,
                                                    e
                                                )
                                            }
                                            className="flex-shrink-0 text-gray-400 hover:text-red-600 dark:hover:text-red-400"
                                            aria-label="Delete notification"
                                        >
                                            <FaTimes className="w-3 h-3" />
                                        </button>
                                    </div>
                                    <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                                        {notification.message}
                                    </p>
                                    <div className="flex items-center gap-2 mt-2 text-xs text-gray-500 dark:text-gray-400">
                                        <span>
                                            {getTimeAgo(notification.createdAt)}
                                        </span>
                                        {notification.senderDisplay?.name && (
                                            <>
                                                <span>•</span>
                                                <span>
                                                    from{" "}
                                                    {
                                                        notification
                                                            .senderDisplay.name
                                                    }
                                                </span>
                                            </>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    ))
                )}
            </div>

            {/* Footer - Only show refresh if callback provided */}
            {notifications.length > 0 && onRefresh && (
                <div className="p-3 border-t border-gray-200 dark:border-gray-700 text-center">
                    <button
                        onClick={onRefresh}
                        className="text-sm text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
                    >
                        Refresh
                    </button>
                </div>
            )}
        </div>
    );
}
