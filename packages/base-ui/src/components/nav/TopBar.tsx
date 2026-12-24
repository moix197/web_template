"use client";

import { NotificationCenter } from "@moix197/notifications";
import { SolidButton } from "../buttons/GeneralButtons";
import { UserMenu } from "./UserMenu";
import { FaCompass } from "@react-icons/all-files/fa/FaCompass";
import { HiMenu } from "@react-icons/all-files/hi/HiMenu";
import { HiX } from "@react-icons/all-files/hi/HiX";
import { useSidebar } from "../ui/sidebar";
import { uiStrings, useLocale } from "@moix197/i18n";

interface TopBarProps {
    activeTenantId?: string;
    tenantSlug?: string;
    title?: string;
    className?: string;
    notifications?: React.ComponentProps<typeof NotificationCenter>["notifications"];
    /** Whether the bell offers to delete a notification. Default: true. */
    canDeleteNotifications?: boolean;
    /** See `onReadChange` of `NotificationDropdown`. */
    onNotificationsReadChange?: React.ComponentProps<typeof NotificationCenter>["onReadChange"];
    /** See `onDeleted` of `NotificationDropdown`. */
    onNotificationDeleted?: React.ComponentProps<typeof NotificationCenter>["onDeleted"];
    onCommandPaletteOpen?: () => void;
    /** Session user fields (each may be `null` / unset). */
    user?: {
        name?: string | null;
        email?: string | null;
        image?: string | null;
    };
    onUserSettingsClick?: () => void;
    onLogout?: () => void;
}

export function TopBar({
    activeTenantId,
    tenantSlug,
    title,
    className = "",
    notifications = [],
    canDeleteNotifications,
    onNotificationsReadChange,
    onNotificationDeleted,
    onCommandPaletteOpen,
    user,
    onUserSettingsClick,
    onLogout,
}: TopBarProps) {
    const { openMobile, toggleSidebar } = useSidebar();
    const { locale: uiLocale } = useLocale();

    return (
        <div
            className={`sticky top-0 z-10 w-full bg-secondary dark:bg-primary border-b border-third-darker px-4 md:px-6 py-3 flex items-center justify-between ${className}`}
        >
            {/* Left side - Title/Breadcrumbs */}
            <div className="flex items-center gap-3">
                {title && (
                    <h1 className="text-xl font-semibold text-secondary">
                        {title}
                    </h1>
                )}
            </div>

            {/* Right side - Theme Toggle, Command Palette, Notifications & User Menu */}
            <div className="flex w-full justify-end items-center gap-3">
                {/* Command Palette Button (Desktop only) */}
                {onCommandPaletteOpen && (
                    <SolidButton
                        onClick={onCommandPaletteOpen}
                        className="hidden md:flex md:px-2 h-9"
                        aria-label={uiStrings.nav.openQuickNavigation[uiLocale]}
                        popoverText={uiStrings.nav.openQuickNavigation[uiLocale]}
                        popoverPosition="bottom"
                    >
                        <FaCompass size={20} />
                    </SolidButton>
                )}

                {activeTenantId && (
                    <NotificationCenter
                        notifications={notifications}
                        activeTenantId={activeTenantId}
                        tenantSlug={tenantSlug}
                        canDelete={canDeleteNotifications}
                        onReadChange={onNotificationsReadChange}
                        onDeleted={onNotificationDeleted}
                    />
                )}

                {user && onLogout && (
                    <UserMenu
                        user={user}
                        onSettingsClick={onUserSettingsClick}
                        onLogout={onLogout}
                    />
                )}

                {/* Mobile Menu Button */}
                <div className="md:hidden">
                    <SolidButton
                        onClick={toggleSidebar}
                        color="gray"
                        className="p-2 py-0 h-9"
                        aria-label={uiStrings.nav.toggleNavigationMenu[uiLocale]}
                    >
                        {openMobile ? (
                            <HiX size={20} />
                        ) : (
                            <HiMenu size={20} />
                        )}
                    </SolidButton>
                </div>
            </div>
        </div>
    );
}
