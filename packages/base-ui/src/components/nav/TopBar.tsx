"use client";

import { useState, useRef, useEffect } from "react";
import { NotificationBell, NotificationDropdown } from "@moix197/notifications";

interface TopBarProps {
    userTenantId?: string;
    activeTenantId?: string;
    tenantSlug?: string;
    title?: string;
    className?: string;
    notifications?: any[];
}

export function TopBar({
    userTenantId,
    activeTenantId,
    tenantSlug,
    title,
    className = "",
    notifications = [],
}: TopBarProps) {
    const [showNotifications, setShowNotifications] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        console.log("notifications", notifications);
    }, [notifications]);
    // Close dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (
                dropdownRef.current &&
                !dropdownRef.current.contains(event.target as Node)
            ) {
                setShowNotifications(false);
            }
        };

        if (showNotifications) {
            document.addEventListener("mousedown", handleClickOutside);
        }

        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
        };
    }, [showNotifications]);

    return (
        <div
            className={`sticky top-0 z-10 w-full bg-gray-800 border-b border-gray-700 px-4 md:px-6 py-3 flex items-center justify-between ${className}`}
        >
            {/* Left side - Title/Breadcrumbs */}
            <div className="flex items-center">
                {title && (
                    <h1 className="text-xl font-semibold text-white">
                        {title}
                    </h1>
                )}
            </div>

            {/* Right side - Notifications & User Menu */}
            <div className="flex items-center gap-4 relative" ref={dropdownRef}>
                <>
                    <NotificationBell
                        notifications={notifications}
                        onOpenDropdown={() =>
                            setShowNotifications(!showNotifications)
                        }
                    />

                    {console.log("showNotifications", showNotifications)}
                    {console.log("activeTenantId", activeTenantId)}
                    {showNotifications && activeTenantId && (
                        <div className="absolute top-full right-0">
                            <NotificationDropdown
                                notifications={notifications}
                                activeTenantId={activeTenantId}
                                tenantSlug={tenantSlug}
                                onClose={() => setShowNotifications(false)}
                            />
                        </div>
                    )}
                </>
            </div>
        </div>
    );
}
