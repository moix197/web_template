"use client";

import { useState, useRef, useEffect } from "react";
import { NotificationBell, NotificationDropdown } from "@moix197/notifications";
import { ThemeToggle } from "../buttons/ThemeToggle";
import { SolidButton } from "../buttons/GeneralButtons";
import { FaCompass } from "@react-icons/all-files/fa/FaCompass";
import { HiMenu } from "@react-icons/all-files/hi/HiMenu";
import { HiX } from "@react-icons/all-files/hi/HiX";
import { useAppLayout } from "../../providers/AppLayoutProvider";

interface TopBarProps {
    userTenantId?: string;
    activeTenantId?: string;
    tenantSlug?: string;
    title?: string;
    className?: string;
    notifications?: any[];
    onCommandPaletteOpen?: () => void;
}

export function TopBar({
    userTenantId,
    activeTenantId,
    tenantSlug,
    title,
    className = "",
    notifications = [],
    onCommandPaletteOpen,
}: TopBarProps) {
    const { state, toggleMobileNav } = useAppLayout();
    const [showNotifications, setShowNotifications] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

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
            className={`sticky top-0 z-10 w-full bg-primary border-b border-gray-700 px-4 md:px-6 py-3 flex items-center justify-between ${className}`}
        >
            {/* Left side - Hamburger Menu & Title/Breadcrumbs */}
            <div className="flex items-center gap-3">
                {title && (
                    <h1 className="text-xl font-semibold text-secondary">
                        {title}
                    </h1>
                )}
            </div>

            {/* Right side - Theme Toggle, Command Palette, Notifications & User Menu */}
            <div
                className="flex w-full justify-end items-center gap-3 relative"
                ref={dropdownRef}
            >
                <>
                    <ThemeToggle />

                    {/* Command Palette Button (Desktop only) */}
                    {onCommandPaletteOpen && (
                        <SolidButton
                            onClick={onCommandPaletteOpen}
                            className="hidden md:flex md:px-2 h-9"
                            aria-label="Open quick navigation (ctrl+K)"
                            popoverText="Open quick navigation (ctrl+K)"
                            popoverPosition="bottom"
                        >
                            <FaCompass size={20} />
                        </SolidButton>
                    )}

                    <NotificationBell
                        notifications={notifications}
                        onOpenDropdown={() =>
                            setShowNotifications(!showNotifications)
                        }
                    />

                    {showNotifications && activeTenantId && (
                        <NotificationDropdown
                            notifications={notifications}
                            activeTenantId={activeTenantId}
                            tenantSlug={tenantSlug}
                            onClose={() => setShowNotifications(false)}
                        />
                    )}
                    {/* Mobile Menu Button */}
                    <div className="md:hidden">
                        <SolidButton
                            onClick={toggleMobileNav}
                            color="gray"
                            className="p-2 py-0 h-9"
                            aria-label="Toggle navigation menu"
                        >
                            {state.isMobileNavOpen ? (
                                <HiX size={20} />
                            ) : (
                                <HiMenu size={20} />
                            )}
                        </SolidButton>
                    </div>
                </>
            </div>
        </div>
    );
}
