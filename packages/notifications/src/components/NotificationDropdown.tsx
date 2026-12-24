"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
    CloseButton,
    SolidButton,
    Badge,
    Avatar,
    Separator,
    ScrollArea,
} from "@moix197/base-ui";
import { FaBell } from "@react-icons/all-files/fa/FaBell";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";
import { useNotificationActions } from "../providers/NotificationContextProvider";
import { markAllNotificationsRead } from "../utils/markAllNotificationsRead";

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
    onRefresh?: () => void;
    /** Whether the person's role may delete notifications; without it the button is not shown. Default: true. */
    canDelete?: boolean;
    /** Called with `true` as soon as notifications are marked read, and with `false` when saving them failed (some may be saved). */
    onReadChange?: (ids: string[], read: boolean) => void;
    /** Called once a notification is deleted. */
    onDeleted?: (id: string) => void;
}

type BadgeColor = NonNullable<React.ComponentProps<typeof Badge>["color"]>;

const typeToBadgeColor: Record<NotificationItem["type"], BadgeColor> = {
    success: "success",
    warning: "warning",
    error: "failure",
    info: "info",
};

function getTimeAgo(dateString: string, locale: string) {
    const date = new Date(dateString);
    const now = new Date();
    const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

    if (seconds < 60) return rtf.format(0, "second");
    if (seconds < 3600) return rtf.format(-Math.floor(seconds / 60), "minute");
    if (seconds < 86400) return rtf.format(-Math.floor(seconds / 3600), "hour");
    if (seconds < 604800) return rtf.format(-Math.floor(seconds / 86400), "day");
    return date.toLocaleDateString(locale);
}

export function NotificationDropdown({
    notifications,
    activeTenantId,
    tenantSlug,
    onRefresh,
    canDelete = true,
    onReadChange,
    onDeleted,
}: NotificationDropdownProps) {
    const [isLoading, setIsLoading] = useState(false);
    const router = useRouter();
    const { locale } = useLocale();
    const { showNotification } = useNotificationActions();

    const markAsRead = async (notificationId: string) => {
        onReadChange?.([notificationId], true);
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

            if (!response.ok) {
                throw new Error(`Marking the notification read failed (${response.status})`);
            }
            onRefresh?.();
        } catch (error) {
            console.error("Error marking notification as read:", error);
            onReadChange?.([notificationId], false);
        }
    };

    const markAllAsRead = async () => {
        const unreadIds = notifications
            .filter((n) => !n.read)
            .map((n) => n._id);

        if (unreadIds.length === 0) return;

        setIsLoading(true);
        onReadChange?.(unreadIds, true);
        try {
            await markAllNotificationsRead({ ids: unreadIds, activeTenantId });
        } catch (error) {
            console.error("Error marking all notifications as read:", error);
            onReadChange?.(unreadIds, false);
            showNotification({
                err: true,
                message: uiStrings.notifications.markAllReadFailed[locale],
            });
        }
        // Refresh either way: chunks sent before a failure stay marked read.
        onRefresh?.();
        setIsLoading(false);
    };

    const handleNotificationClick = async (notification: NotificationItem) => {
        if (!notification.read) {
            await markAsRead(notification._id);
        }

        if (notification.relatedItem && tenantSlug) {
            const url = `/dashboard/${tenantSlug}/${notification.relatedItem.category}/${notification.relatedItem.itemId}`;
            router.push(url);
        }
    };

    const deleteNotification = async (
        notificationId: string,
        e: React.MouseEvent,
    ) => {
        e.stopPropagation();
        setIsLoading(true);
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
                onDeleted?.(notificationId);
                onRefresh?.();
            }
        } catch (error) {
            console.error("Error deleting notification:", error);
        }
        setIsLoading(false);
    };

    const unreadCount = notifications.filter((n) => !n.read).length;

    const typeLabelMap: Record<string, string> = {
        info: uiStrings.notifications.typeInfo[locale],
        success: uiStrings.notifications.typeSuccess[locale],
        warning: uiStrings.notifications.typeWarning[locale],
        error: uiStrings.notifications.typeError[locale],
    };

    return (
        <div
            role="region"
            aria-label={`${uiStrings.notifications.notifications[locale]}${unreadCount > 0 ? `, ${unreadCount} ${uiStrings.notifications.unread[locale]}` : ""}`}
        >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3">
                <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-foreground">
                        {uiStrings.notifications.notifications[locale]}
                    </h3>
                    {unreadCount > 0 && (
                        <Badge color="info">{unreadCount} {uiStrings.notifications.nNew[locale]}</Badge>
                    )}
                </div>
                <div className="flex items-center gap-1">
                    {unreadCount > 0 && (
                        <SolidButton
                            onClick={markAllAsRead}
                            disabled={isLoading}
                            isLoading={isLoading}
                            className="text-xs px-2 py-1 h-auto bg-transparent text-accent hover:text-accent/80 hover:bg-accent/10 disabled:opacity-50"
                            aria-label={`${uiStrings.notifications.markAllRead[locale]} ${unreadCount}`}
                        >
                            {isLoading ? "" : uiStrings.notifications.markAllRead[locale]}
                        </SolidButton>
                    )}
                </div>
            </div>

            <Separator />

            {/* Notifications List */}
            <ScrollArea className="[&>[data-radix-scroll-area-viewport]]:max-h-80">
                <ul role="list" aria-label={uiStrings.notifications.notificationsList[locale]}>
                    {notifications.length === 0 ? (
                        <li className="flex flex-col items-center justify-center py-12 px-4 text-muted-foreground">
                            <FaBell className="w-8 h-8 mb-3 opacity-30" />
                            <p className="text-sm">{uiStrings.notifications.noNotificationsYet[locale]}</p>
                        </li>
                    ) : (
                        notifications.map((notification, index) => (
                            <li key={notification._id}>
                                <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={() =>
                                        handleNotificationClick(notification)
                                    }
                                    onKeyDown={(e) => {
                                        if (
                                            e.key === "Enter" ||
                                            e.key === " "
                                        ) {
                                            e.preventDefault();
                                            handleNotificationClick(
                                                notification,
                                            );
                                        }
                                    }}
                                    aria-label={`${notification.read ? uiStrings.notifications.read[locale] : uiStrings.notifications.unread[locale]} notification from ${notification.senderDisplay?.name || uiStrings.notifications.systemSender[locale]}: ${notification.title}. ${notification.message}`}
                                    className={`flex items-start gap-3 px-4 py-3 cursor-pointer transition-colors hover:bg-third/20 focus:outline-none border-b border-gray-800 ${
                                        !notification.read ? "bg-accent/5" : ""
                                    }`}
                                >
                                    {/* Avatar / Unread dot */}
                                    <div className="relative flex-shrink-0 mt-0.5">
                                        <Avatar
                                            name={
                                                notification.senderDisplay
                                                    ?.name || uiStrings.notifications.systemSender[locale]
                                            }
                                            className="w-8 h-8 text-xs"
                                        />
                                        {!notification.read && (
                                            <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 bg-accent rounded-full border-2 border-popover" />
                                        )}
                                    </div>

                                    {/* Content */}
                                    <div className="flex-1 min-w-0 py-1">
                                        <div className="flex items-start justify-between gap-2">
                                            <h4
                                                className={`text-sm leading-snug truncate ${
                                                    !notification.read
                                                        ? "font-semibold text-foreground"
                                                        : "font-medium text-foreground/80"
                                                }`}
                                            >
                                                {notification.title}
                                            </h4>
                                        </div>
                                        <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                                            {notification.message}
                                        </p>
                                        <div className="flex items-center gap-2 mt-1.5">
                                            <Badge
                                                color={
                                                    typeToBadgeColor[
                                                        notification.type
                                                    ] || "info"
                                                }
                                                className="text-[10px] px-1.5 py-0"
                                            >
                                                {typeLabelMap[notification.type] ?? notification.type}
                                            </Badge>
                                            <span className="text-[11px] text-muted-foreground/70">
                                                {getTimeAgo(
                                                    notification.createdAt,
                                                    locale,
                                                )}
                                            </span>
                                            {notification.senderDisplay
                                                ?.name && (
                                                <>
                                                    <span className="text-[11px] text-muted-foreground/40">
                                                        &middot;
                                                    </span>
                                                    <span className="text-[11px] text-muted-foreground/70 truncate">
                                                        {
                                                            notification
                                                                .senderDisplay
                                                                .name
                                                        }
                                                    </span>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                    {canDelete && (
                                        <div>
                                            <CloseButton
                                                onClick={(e) =>
                                                    deleteNotification(
                                                        notification._id,
                                                        e,
                                                    )
                                                }
                                                label={interpolate(uiStrings.notifications.deleteNotificationLabel[locale], { title: notification.title })}
                                            />
                                        </div>
                                    )}
                                </div>
                                {index < notifications.length - 1 && (
                                    <Separator />
                                )}
                            </li>
                        ))
                    )}
                </ul>
            </ScrollArea>

            {/* Footer */}
            {notifications.length > 0 && onRefresh && (
                <>
                    <Separator />
                    <div className="px-4 py-2.5 text-center">
                        <SolidButton
                            onClick={onRefresh}
                            className="w-full text-xs py-1.5 h-auto bg-transparent text-accent hover:text-accent/80 hover:bg-accent/10"
                        >
                            {uiStrings.common.refresh[locale]}
                        </SolidButton>
                    </div>
                </>
            )}
        </div>
    );
}
