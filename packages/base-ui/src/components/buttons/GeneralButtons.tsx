"use client";

import React, { useState } from "react";
import { Button } from "./Button";
import type { ButtonProps } from "./Button";
import { getButtonTextClasses } from "./buttonColours";
import { Link } from "@moix197/next-ui";
import { ConfirmationModal } from "../modals/ConfirmationModal";
import { HoverTooltip } from "../popovers/HoverTooltip";
import { LoadingCont } from "@moix197/base-ui";
import type { LoadingContProps } from "../loaders/LoadingCont";
import { useNavigationPrefetch, isTouchDevice } from "@moix197/helpers";

interface SpinnerOpts {
    size?: "xs" | "sm" | "md" | "lg";
    color?: LoadingContProps["color"];
    className?: string;
}

/** Optional texts of the confirmation dialog shown when `checkConfirmation` is set. */
interface ConfirmationData {
    titleText?: string | null;
    bodyText?: string | null;
    confirmText?: string | null;
    closeText?: string | null;
    actionColor?: string | null;
}

// Props forwarded to the inner <Button> (aria-*, type, variant, ...; data-* attributes
// are accepted by JSX on any element).
type ForwardedButtonProps = Omit<
    ButtonProps,
    | "children"
    | "className"
    | "color"
    | "size"
    | "disabled"
    | "title"
    | "onClick"
    | "onKeyDown"
    | "onMouseEnter"
    | "onTouchStart"
    | "onTouchEnd"
>;

interface Props extends ForwardedButtonProps {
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
    confirmationData?: ConfirmationData;
    popoverText?: string;
    title?: string;
    ref?: React.Ref<HTMLButtonElement>;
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
}

/**
 * The dialog texts with `null` read as unset, so `ConfirmationModal`'s
 * default texts apply (a default parameter ignores `undefined` only).
 */
function toConfirmationModalTexts(data: ConfirmationData | undefined) {
    return {
        titleText: data?.titleText ?? undefined,
        bodyText: data?.bodyText ?? undefined,
        confirmText: data?.confirmText ?? undefined,
        closeText: data?.closeText ?? undefined,
        actionColor: data?.actionColor ?? undefined,
    };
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
    confirmationData,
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
        "bg-button hover:bg-button-hover text-xs min-h-auto min-w-auto";
    const finalClassName = `${base} ${defaults} ${getButtonTextClasses(className)} ${className}`;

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
                            color={spinner?.color || undefined}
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
                    {...toConfirmationModalTexts(confirmationData)}
                    onClose={() => {
                        setIsConfirmationModalOpen(false);
                    }}
                    onConfirm={onClick}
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

export { toConfirmationModalTexts, SolidButton };
