"use client";

import React, { useState } from "react";
import { Button } from "./Button";
import { Link } from "@moix197/next-ui";
import { ConfirmationModal } from "../modals/ConfirmationModal";
import { HoverTooltip } from "../popovers/HoverTooltip";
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
        e: React.MouseEvent<HTMLButtonElement | HTMLAnchorElement>,
    ) => void | Promise<void> | null;
    onKeyDown?: (
        e: React.KeyboardEvent<HTMLButtonElement | HTMLAnchorElement>,
    ) => void | Promise<void> | null;
    onMouseEnter?: (
        e: React.MouseEvent<HTMLElement>,
    ) => void | Promise<void> | null;
    onTouchStart?: (e: React.TouchEvent<HTMLElement>) => void;
    onTouchEnd?: (e: React.TouchEvent<HTMLElement>) => void;
    // Forward unknown props (e.g., aria-* and data-* injected by Radix `asChild`
    // triggers like DropdownMenuTrigger) to the inner <Button>.
    [key: string]: any;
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
    ...rest
}: Props) => {
    const [isLocalLoading, setIsLocalLoading] = useState(false);
    const [isConfirmationModalOpen, setIsConfirmationModalOpen] =
        useState(false);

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
        e: React.MouseEvent<HTMLButtonElement | HTMLAnchorElement>,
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

    const base =
        "whitespace-nowrap cursor-pointer flex uppercase w-full focus:ring-0 ring-0 disabled:opacity-60 disabled:cursor-not-allowed";
    const defaults =
        "text-white bg-third-dark/80 dark:bg-third-darker hover:bg-third-dark hover:text-secondary dark:hover:text-primary text-xs min-h-auto min-w-auto";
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
        ...rest,
    };

    // Extract button content with all internal functionality
    const content = (
        <HoverTooltip text={popoverText} position={popoverPosition}>
            <div
                className="relative"
                onTouchStart={(e) => {
                    // Automatic route prefetch on touch (mobile)
                    if (isTouch && href) {
                        handleRoutePrefetch();
                    }
                    // Prop handler for custom prefetch logic (if provided)
                    if (onTouchStart) onTouchStart(e);
                }}
                onTouchEnd={(e) => {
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
            </div>
        </HoverTooltip>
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
                    onClose={() => {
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
