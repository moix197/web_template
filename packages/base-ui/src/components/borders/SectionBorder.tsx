"use client";

import { useEffect, useState, useRef } from "react";
import { setLocalStorage, getLocalStorage } from "@moix197/helpers";
import { HiChevronDown } from "@react-icons/all-files/hi/HiChevronDown";
import { SolidButton } from "../buttons/GeneralButtons";

interface BadgeConfig {
    count?: number;
    status?: "complete" | "incomplete" | "info";
    text?: string;
}

interface HeaderAction {
    label: string;
    icon?: React.ComponentType<{ className?: string }>;
    onClick: () => void | Promise<void>;
    variant?: "primary" | "secondary" | "ghost";
    disabled?: boolean;
}

interface SectionBorderProps {
    children: React.ReactNode;
    className?: string;

    // Collapsible functionality
    title?: string;
    collapsible?: boolean;
    defaultExpanded?: boolean;
    sectionId?: string;
    pageKey?: string; // Category identifier for shared layout (e.g., "projects" = all projects share, "projects/timeline" = all timeline tabs share)
    persistState?: boolean;

    // Visual enhancements
    badge?: BadgeConfig;
    required?: boolean;
    headerActions?: HeaderAction[];
    headerContent?: React.ReactNode; // Custom components in header
}

function SectionBorder({
    children,
    className = "",
    title,
    collapsible = false,
    defaultExpanded = true,
    sectionId,
    pageKey,
    persistState = true,
    badge,
    required = false,
    headerActions = [],
    headerContent,
}: SectionBorderProps) {
    const buttonRef = useRef<HTMLButtonElement>(null);
    const [announcement, setAnnouncement] = useState("");

    // Generate storage key (category-level if pageKey provided)
    const getStorageKey = (): string | null => {
        // Need at least pageKey OR sectionId for persistence
        if (!pageKey && !sectionId) return null;

        if (pageKey && sectionId) {
            // Category + Section: section_projects_files_expanded
            return `section_${pageKey}_${sectionId}_expanded`;
        }

        if (pageKey) {
            // Category only: section_projects_expanded (all sections share)
            return `section_${pageKey}_expanded`;
        }

        // Global section: section_files_expanded
        return `section_${sectionId}_expanded`;
    };

    const storageKey = getStorageKey();

    // Warn if collapsible but no pageKey or sectionId (persistence won't work)
    useEffect(() => {
        if (collapsible && persistState && !pageKey && !sectionId) {
            console.warn(
                `[SectionBorder] collapsible={true} with persistState={true} requires either 'pageKey' or 'sectionId' prop for localStorage to work. ` +
                    `Section: "${title || "untitled"}"`,
            );
        }
    }, [collapsible, persistState, pageKey, sectionId, title]);

    // Get initial state from localStorage on mount
    const getInitialState = (): boolean => {
        if (!collapsible) return true;

        // Check localStorage if we have persistState and storageKey
        if (persistState && storageKey) {
            const saved = getLocalStorage<boolean>(storageKey);
            return saved !== null ? saved : defaultExpanded;
        }

        return defaultExpanded;
    };

    const [isExpanded, setIsExpanded] = useState(getInitialState);

    // Save to localStorage when state changes
    useEffect(() => {
        if (collapsible && persistState && storageKey) {
            setLocalStorage(storageKey, isExpanded);
        }
    }, [isExpanded, collapsible, persistState, storageKey]);

    const handleToggle = () => {
        if (!collapsible || required) return;

        const newState = !isExpanded;
        setIsExpanded(newState);

        // Announce to screen readers
        setAnnouncement(
            `${title || "Section"} ${newState ? "expanded" : "collapsed"}`,
        );

        // Clear announcement after it's been read
        setTimeout(() => setAnnouncement(""), 1000);

        // If collapsing, return focus to button
        if (!newState && buttonRef.current) {
            buttonRef.current.focus();
        }
    };

    // Handle keyboard navigation
    const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
        if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            handleToggle();
        }
    };

    // Non-collapsible or no title: render simple border
    if (!collapsible || !title) {
        return (
            <div
                className={`p-4 mb-2 bg-primary rounded-lg border border-third-darker ${className}`}
            >
                <div>{children}</div>
            </div>
        );
    }

    // Badge classes
    const getBadgeClasses = () => {
        const baseClasses = "px-2 py-1 rounded text-xs font-medium";
        if (badge?.status === "complete")
            return `${baseClasses} bg-green-600/80 text-white`;
        if (badge?.status === "incomplete")
            return `${baseClasses} bg-yellow-600/80 text-white`;
        if (badge?.status === "info")
            return `${baseClasses} bg-blue-600/80 text-white`;
        return `${baseClasses} bg-gray-600/80 text-white`;
    };

    // Action button classes
    const getActionButtonClasses = (
        variant: string = "primary",
        disabled?: boolean,
    ) => {
        const baseClasses =
            "inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors min-h-[44px] focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-gray-800";

        if (disabled) {
            return `${baseClasses} opacity-50 cursor-not-allowed`;
        }

        if (variant === "primary") {
            return `${baseClasses} bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800`;
        }
        if (variant === "secondary") {
            return `${baseClasses} bg-gray-600 text-white hover:bg-gray-700 active:bg-gray-800`;
        }
        // ghost
        return `${baseClasses} text-gray-300 hover:bg-gray-700/50 active:bg-gray-700/70`;
    };

    // Collapsible with title
    return (
        <div
            className={`mb-2 bg-primary rounded-lg border border-third-darker h-auto ${className} ${!isExpanded && "!h-auto"}`}
            data-section-id={sectionId}
            data-page-key={pageKey}
        >
            {/* Screen reader announcements */}
            <div aria-live="polite" aria-atomic="true" className="sr-only">
                {announcement}
            </div>

            {/* Header */}
            <div className="px-4 py-3 rounded-t-lg">
                {/* Desktop: Single row */}
                <div className="hidden sm:flex items-center gap-3">
                    {/* Title + Badge */}
                    <div className="flex items-center gap-3 flex-1">
                        <h3
                            id={
                                sectionId
                                    ? `section-heading-${sectionId}`
                                    : undefined
                            }
                            className=" font-semibold text-secondary uppercase"
                        >
                            {title}
                        </h3>

                        {required && (
                            <span
                                className="text-red-500 text-sm"
                                aria-label="required"
                            >
                                *
                            </span>
                        )}

                        {badge && (
                            <span
                                className={getBadgeClasses()}
                                aria-label={
                                    badge.text ||
                                    (badge.count !== undefined
                                        ? `${badge.count} items`
                                        : badge.status)
                                }
                            >
                                {badge.text ||
                                    (badge.count !== undefined
                                        ? `${badge.count}`
                                        : badge.status)}
                            </span>
                        )}
                    </div>

                    {/* Header Actions */}
                    {headerActions.length > 0 && (
                        <div className="flex items-center gap-2">
                            {headerActions.map((action, index) => (
                                <button
                                    key={index}
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (!action.disabled) {
                                            action.onClick();
                                        }
                                    }}
                                    disabled={action.disabled}
                                    className={getActionButtonClasses(
                                        action.variant,
                                        action.disabled,
                                    )}
                                    aria-label={action.label}
                                >
                                    {action.icon && (
                                        <action.icon className="w-4 h-4" />
                                    )}
                                    <span>{action.label}</span>
                                </button>
                            ))}
                        </div>
                    )}

                    {/* Custom Header Content */}
                    {headerContent && (
                        <div className="flex items-center gap-2">
                            {headerContent}
                        </div>
                    )}

                    {/* Collapse Button */}
                    {!required && (
                        <SolidButton
                            ref={buttonRef}
                            onClick={handleToggle}
                            onKeyDown={handleKeyDown}
                            className="cursor-pointer bg-transparent p-2"
                            aria-expanded={isExpanded}
                            aria-controls={
                                sectionId
                                    ? `section-content-${sectionId}`
                                    : undefined
                            }
                            aria-label={`${
                                isExpanded ? "Collapse" : "Expand"
                            } ${title} section`}
                        >
                            <HiChevronDown
                                className={`text-secondary transition-transform ${
                                    isExpanded ? "rotate-180" : "rotate-0"
                                }`}
                                size={30}
                                aria-hidden="true"
                            />
                        </SolidButton>
                    )}
                </div>

                {/* Mobile: Stacked rows */}
                <div className="flex sm:hidden flex-col gap-2">
                    {/* Row 1: Title + Collapse Button */}
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3 flex-1">
                            <h3 className="text-lg font-semibold text-gray-100">
                                {title}
                            </h3>

                            {required && (
                                <span
                                    className="text-red-500 text-sm"
                                    aria-label="required"
                                >
                                    *
                                </span>
                            )}

                            {badge && (
                                <span className={getBadgeClasses()}>
                                    {badge.count !== undefined
                                        ? `${badge.count}`
                                        : badge.status}
                                </span>
                            )}
                        </div>

                        {!required && (
                            <button
                                ref={buttonRef}
                                type="button"
                                onClick={handleToggle}
                                onKeyDown={handleKeyDown}
                                className="p-2 rounded-lg hover:bg-gray-700/50 transition-colors min-w-[44px] min-h-[44px]"
                                aria-expanded={isExpanded}
                                aria-label={`${
                                    isExpanded ? "Collapse" : "Expand"
                                } ${title} section`}
                            >
                                <HiChevronDown
                                    className={`w-5 h-5 text-gray-400 transition-transform ${
                                        isExpanded ? "rotate-180" : "rotate-0"
                                    }`}
                                    aria-hidden="true"
                                />
                            </button>
                        )}
                    </div>

                    {/* Row 2: Actions (Icon only on mobile) */}
                    {(headerActions.length > 0 || headerContent) && (
                        <div className="flex items-center gap-2">
                            {headerActions.map((action, index) => (
                                <button
                                    key={index}
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (!action.disabled) {
                                            action.onClick();
                                        }
                                    }}
                                    disabled={action.disabled}
                                    className={getActionButtonClasses(
                                        action.variant,
                                        action.disabled,
                                    )}
                                    aria-label={action.label}
                                >
                                    {action.icon && (
                                        <action.icon className="w-4 h-4" />
                                    )}
                                    <span className="sr-only sm:not-sr-only">
                                        {action.label}
                                    </span>
                                </button>
                            ))}

                            {/* Custom Header Content */}
                            {headerContent}
                        </div>
                    )}
                </div>
            </div>
            {/* Content */}
            <div
                id={sectionId ? `section-content-${sectionId}` : undefined}
                role="region"
                aria-labelledby={
                    sectionId ? `section-heading-${sectionId}` : undefined
                }
                aria-hidden={!isExpanded}
                className={`
                    overflow-hidden transition-all duration-200 motion-reduce:transition-none
                    ${
                        isExpanded
                            ? "max-h-[10000px] opacity-100"
                            : "max-h-0 opacity-0"
                    }
                `}
            >
                <div className="p-4 pt-1">{children}</div>
            </div>
        </div>
    );
}

export { SectionBorder };
export type { SectionBorderProps, BadgeConfig, HeaderAction };
