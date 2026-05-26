"use client";

import { NotificationCenter } from "@moix197/notifications";
import { ThemeToggle } from "../buttons/ThemeToggle";
import { SolidButton } from "../buttons/GeneralButtons";
import { UserMenu } from "./UserMenu";
import { FaCompass } from "@react-icons/all-files/fa/FaCompass";
import { HiMenu } from "@react-icons/all-files/hi/HiMenu";
import { HiX } from "@react-icons/all-files/hi/HiX";
import { useSidebar } from "../ui/sidebar";

const SUPPORTED_LOCALES = ["en", "es"] as const;

interface TopBarProps {
    userTenantId?: string;
    activeTenantId?: string;
    tenantSlug?: string;
    title?: string;
    className?: string;
    notifications?: any[];
    onCommandPaletteOpen?: () => void;
    user?: {
        name: string;
        email: string;
        image?: string;
    };
    onUserSettingsClick?: () => void;
    onLogout?: () => void;
    /** Currently active locale code (e.g. "en", "es"). Renders LanguageToggle when provided alongside onLocaleChange. */
    locale?: string;
    /** Callback invoked when the user selects a different locale. No context import — purely prop-driven. */
    onLocaleChange?: (locale: string) => void;
}

export function TopBar({
    userTenantId,
    activeTenantId,
    tenantSlug,
    title,
    className = "",
    notifications = [],
    onCommandPaletteOpen,
    user,
    onUserSettingsClick,
    onLogout,
    locale,
    onLocaleChange,
}: TopBarProps) {
    const { openMobile, toggleSidebar } = useSidebar();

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

            {/* Right side - Theme Toggle, Language Toggle, Command Palette, Notifications & User Menu */}
            <div className="flex w-full justify-end items-center gap-3">
                <ThemeToggle />

                {/* Language Toggle — only rendered when caller provides both locale and onLocaleChange */}
                {locale !== undefined && onLocaleChange && (
                    <div className="hidden md:flex items-center gap-1" role="group" aria-label="Language selection">
                        {SUPPORTED_LOCALES.map((code) => (
                            <SolidButton
                                key={code}
                                onClick={() => onLocaleChange(code)}
                                className={`px-2 h-9 text-xs uppercase ${
                                    locale === code
                                        ? "bg-third-dark text-white"
                                        : "opacity-60 hover:opacity-100"
                                }`}
                                aria-label={`Switch to ${code === "en" ? "English" : "Spanish"}`}
                                aria-pressed={locale === code}
                            >
                                {code.toUpperCase()}
                            </SolidButton>
                        ))}
                    </div>
                )}

                {/* Command Palette Button (Desktop only) */}
                {onCommandPaletteOpen && (
                    <SolidButton
                        onClick={onCommandPaletteOpen}
                        className="hidden md:flex md:px-2 h-9"
                        aria-label="Open quick navigation (⌘+K)"
                        popoverText="Open quick navigation (⌘+K)"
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
                        aria-label="Toggle navigation menu"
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
