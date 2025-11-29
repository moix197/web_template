"use client";

import React, { useState } from "react";
import { Button, Popover } from "flowbite-react";
import { Link } from "@moix197/next-ui";
import { ConfirmationModal } from "../modals/ConfirmationModal";
import { CustomPopover } from "../popovers/CustomPopover";
import { LoadingCont } from "@moix197/base-ui";
import { useNavigationPrefetch, isTouchDevice } from "@moix197/helpers";

interface SpinnerOpts {
    size?: "xs" | "sm" | "md" | "lg";
    color?: string;
    className?: string;
}

interface Props {
    children?: React.ReactNode;
    href?: string;
    className?: string;
    /** keep for API compat; not used because we disable Flowbite variants */
    color?: string;
    size?: string;
    spinner?: SpinnerOpts;
    disabled?: boolean;
    isLoading?: boolean;
    checkConfirmation?: boolean;
    confirmationData?: any;
    popoverText?: string;
    title?: string;
    ref?: any;
    popoverPosition?: string | null;
    onClick?: (
        e: React.MouseEvent<HTMLButtonElement | HTMLAnchorElement>
    ) => void | Promise<void> | null;
    onKeyDown?: (
        e: React.KeyboardEvent<HTMLButtonElement | HTMLAnchorElement>
    ) => void | Promise<void> | null;
    onMouseEnter?: (
        e: React.MouseEvent<HTMLElement>
    ) => void | Promise<void> | null;
    onTouchStart?: (e: React.TouchEvent<HTMLElement>) => void;
    onTouchEnd?: (e: React.TouchEvent<HTMLElement>) => void;
}

const SolidButton = ({
    children,
    href,
    className = "",
    color = "none", // ignored on purpose
    size,
    spinner = { size: "sm", color: "info", className: "" },
    onClick = undefined,
    onKeyDown = undefined,
    disabled = false,
    isLoading = false,
    checkConfirmation = false,
    confirmationData = {
        titleText: null,
        bodyText: null,
        confirmText: null,
        closeText: null,
        actionColor: null,
    },
    popoverText,
    popoverPosition = null,
    onMouseEnter = undefined,
    onTouchStart = undefined,
    onTouchEnd = undefined,
    title,
    ref,
}: Props) => {
    const [isLocalLoading, setIsLocalLoading] = useState(false);
    const [isConfirmationModalOpen, setIsConfirmationModalOpen] =
        useState(false);
    const [showPopover, setShowPopover] = useState(false);
    const [longPressTimer, setLongPressTimer] = useState<NodeJS.Timeout | null>(
        null
    );

    // Automatic route prefetch when href is provided
    const prefetchRoute = useNavigationPrefetch();
    const isTouch = isTouchDevice();

    // Internal handler for route prefetch (RSC payload)
    const handleRoutePrefetch = () => {
        if (href) {
            prefetchRoute(href);
        }
    };

    const handleClick = async (
        e: React.MouseEvent<HTMLButtonElement | HTMLAnchorElement>
    ) => {
        if (disabled || isLoading) return;

        if (checkConfirmation) {
            e.preventDefault();
            e.stopPropagation();
            setIsConfirmationModalOpen(true);
            return;
        }

        if (onClick) {
            setIsLocalLoading(true);
            await onClick(e);
            setIsLocalLoading(false);
        }
    };

    const handleTouchStart = (e: React.TouchEvent) => {
        if (disabled || isLoading || !popoverText) return;

        const timer = setTimeout(() => {
            setShowPopover(true);
        }, 1000);
        setLongPressTimer(timer);
    };

    const handleTouchEnd = (e: React.TouchEvent) => {
        if (longPressTimer) {
            clearTimeout(longPressTimer);
            setLongPressTimer(null);
        }

        // Hide popover after a short delay
        if (showPopover) {
            setTimeout(() => setShowPopover(false), 2000);
        }
    };

    const base =
        "whitespace-nowrap cursor-pointer flex uppercase w-full focus:ring-0 ring-0 disabled:opacity-60 disabled:cursor-not-allowed";
    const defaults = "text-white bg-third-dark hover:bg-third";
    const finalClassName = `${base} ${defaults} ${className}`;

    const buttonProps = {
        className: finalClassName,
        color: color,
        size: size,
        onClick: handleClick,
        onKeyDown: onKeyDown,
        disabled: disabled || isLoading,
        ref,
        "aria-busy": isLoading || undefined,
    };

    // Extract button content with all internal functionality
    const content = (
        <div
            className="relative group"
            onTouchStart={(e) => {
                // Internal handler for long-press popover
                handleTouchStart(e);
                // Automatic route prefetch on touch (mobile)
                if (isTouch && href) {
                    handleRoutePrefetch();
                }
                // Prop handler for custom prefetch logic (if provided)
                if (onTouchStart) onTouchStart(e);
            }}
            onTouchEnd={(e) => {
                // Internal handler for popover cleanup
                handleTouchEnd(e);
                // Prop handler (if provided)
                if (onTouchEnd) onTouchEnd(e);
            }}
        >
            <Button {...buttonProps}>
                {isLoading || isLocalLoading ? (
                    <LoadingCont
                        isLoading={isLoading || isLocalLoading}
                        size={spinner?.size || "sm"}
                        color={(spinner?.color as any) || undefined}
                        className={` absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 bg-transparent flex justify-center items-center  ${
                            spinner?.className || ""
                        }`}
                    />
                ) : (
                    children
                )}
            </Button>
            {popoverText && (
                <CustomPopover
                    position={popoverPosition}
                    content={popoverText}
                    show={showPopover}
                />
            )}
        </div>
    );

    return (
        <>
            {checkConfirmation && (
                <ConfirmationModal
                    isOpen={isConfirmationModalOpen}
                    isLoading={isLoading}
                    titleText={confirmationData?.titleText}
                    bodyText={confirmationData?.bodyText}
                    confirmText={confirmationData?.confirmText}
                    closeText={confirmationData?.closeText}
                    actionColor={confirmationData?.actionColor}
                    onClose={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setIsConfirmationModalOpen(false);
                    }}
                    onConfirm={onClick as any}
                />
            )}
            {href ? (
                <Link href={href}>
                    <div
                        onMouseEnter={(e) => {
                            // Automatic route prefetch on hover (desktop)
                            if (!isTouch) {
                                handleRoutePrefetch();
                            }
                            // Prop handler for custom prefetch logic (if provided)
                            if (onMouseEnter) onMouseEnter(e);
                        }}
                    >
                        {content}
                    </div>
                </Link>
            ) : (
                <div
                    onMouseEnter={(e) => {
                        // Prop handler (if provided)
                        if (onMouseEnter) onMouseEnter(e);
                    }}
                >
                    {content}
                </div>
            )}
        </>
    );
};

export { SolidButton };
