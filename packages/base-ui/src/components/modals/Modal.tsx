"use client";

import * as React from "react";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from "../ui/dialog";
import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import { cn } from "../../lib/utils";
import { uiStrings, useLocale } from "@moix197/i18n";

// Flowbite-compatible Modal wrapper
export interface ModalProps {
    show?: boolean; // Flowbite uses "show", shadcn uses "open"
    onClose?: () => void;
    size?:
        | "sm"
        | "md"
        | "lg"
        | "xl"
        | "2xl"
        | "3xl"
        | "4xl"
        | "5xl"
        | "6xl"
        | "7xl"
        | "full";
    dismissible?: boolean;
    className?: string;
    children: React.ReactNode;
    popup?: boolean; // Flowbite "popup" style (no header border)
}

export interface ModalHeaderProps {
    children: React.ReactNode;
    className?: string;
}

export interface ModalBodyProps {
    children: React.ReactNode;
    className?: string;
}

export interface ModalFooterProps {
    children: React.ReactNode;
    className?: string;
}

// Size mapping for DialogContent
const sizeClasses = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-xl",
    "2xl": "max-w-2xl",
    "3xl": "max-w-3xl",
    "4xl": "max-w-4xl",
    "5xl": "max-w-5xl",
    "6xl": "max-w-6xl",
    "7xl": "max-w-7xl",
    full: "w-full h-full max-w-full max-h-full m-0",
};

export const Modal: React.FC<ModalProps> = ({
    show = false,
    onClose,
    size = "md",
    dismissible = true,
    className,
    children,
    popup = false,
}) => {
    const { locale } = useLocale();
    return (
        <Dialog
            open={show}
            onOpenChange={(open) => {
                if (!open && onClose) onClose();
            }}
        >
            <DialogContent
                className={cn(
                    sizeClasses[size],
                    "max-h-[90dvh] overflow-auto",
                    className,
                )}
                closeButtonClassName={" cursor-pointer text-secondary"}
                onInteractOutside={(e) => {
                    if (!dismissible) e.preventDefault();
                }}
                onEscapeKeyDown={(e) => {
                    if (!dismissible) e.preventDefault();
                }}
            >
                {/* Hidden title for accessibility */}
                <VisuallyHidden.Root>
                    <DialogTitle>{uiStrings.common.dialog[locale]}</DialogTitle>
                </VisuallyHidden.Root>
                {children}
            </DialogContent>
        </Dialog>
    );
};

export const ModalHeader: React.FC<ModalHeaderProps> = ({
    children,
    className,
}) => {
    return (
        <DialogHeader className={cn("border-b pb-4", className)}>
            <DialogTitle>{children}</DialogTitle>
        </DialogHeader>
    );
};

export const ModalBody: React.FC<ModalBodyProps> = ({
    children,
    className,
}) => {
    return <div className={cn("py-4", className)}>{children}</div>;
};

export const ModalFooter: React.FC<ModalFooterProps> = ({
    children,
    className,
}) => {
    return <DialogFooter className={className}>{children}</DialogFooter>;
};
