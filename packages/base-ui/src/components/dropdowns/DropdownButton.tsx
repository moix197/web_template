"use client";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { HiDotsVertical } from "@react-icons/all-files/hi/HiDotsVertical";
import { LoadingCont } from "../loaders/LoadingCont";
import { useState } from "react";
import { ConfirmationModal } from "../modals/ConfirmationModal";
import { uiStrings, useLocale } from "@moix197/i18n";

export interface DropdownAction {
    icon?: React.ComponentType<{ className?: string }>;
    label: string;
    onClick: (e: React.MouseEvent) => Promise<void> | void;
    loading?: boolean;
    disabled?: boolean;
    confirmModal?: {
        titleText?: string;
        bodyText?: string;
        confirmText?: string;
        closeText?: string;
    };
    popoverText?: string;
    className?: string;
}

interface DropdownButtonProps {
    items: DropdownAction[];
    triggerIcon?: React.ReactNode;
    triggerLabel?: string;
    className?: string;
    popoverText?: string;
}

export function DropdownButton({
    items,
    triggerIcon = <HiDotsVertical className="h-4 w-4" />,
    triggerLabel,
    className = "",
    popoverText,
}: DropdownButtonProps) {
    const { locale } = useLocale();
    const resolvedPopoverText = popoverText ?? uiStrings.quickMenu.moreActions[locale];
    const [loadingStates, setLoadingStates] = useState<Record<number, boolean>>(
        {}
    );
    const [confirmModalOpen, setConfirmModalOpen] = useState(false);
    const [pendingAction, setPendingAction] = useState<{
        index: number;
        action: DropdownAction;
        event: React.MouseEvent;
    } | null>(null);

    const handleItemClick = async (
        action: DropdownAction,
        index: number,
        e?: React.MouseEvent
    ) => {
        e?.stopPropagation?.();
        e?.preventDefault?.();

        // If action requires confirmation, show modal
        if (action.confirmModal && !action.disabled) {
            // Unchecked: `e` is only omitted by callers outside click handlers.
            setPendingAction({ index, action, event: e as React.MouseEvent });
            setConfirmModalOpen(true);
            return;
        }

        // Execute action immediately
        await executeAction(action, index, e);
    };

    const executeAction = async (
        action: DropdownAction,
        index: number,
        e?: React.MouseEvent
    ) => {
        setLoadingStates((prev) => ({ ...prev, [index]: true }));

        try {
            // Unchecked: same as above; onClick's signature requires an event.
            await action.onClick(e as React.MouseEvent);
        } catch (error) {
            console.error("Error executing dropdown action:", error);
        } finally {
            setLoadingStates((prev) => ({ ...prev, [index]: false }));
        }
    };

    const handleConfirm = async (e: React.MouseEvent) => {
        if (pendingAction) {
            await executeAction(pendingAction.action, pendingAction.index, e);
        }
        setConfirmModalOpen(false);
        setPendingAction(null);
    };

    const handleCancel = () => {
        setConfirmModalOpen(false);
        setPendingAction(null);
    };

    if (items.length === 0) {
        return null;
    }

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <button
                        type="button"
                        aria-label={triggerLabel ? undefined : resolvedPopoverText}
                        className={`whitespace-nowrap cursor-pointer flex uppercase focus:ring-0 ring-0 text-button-text bg-button hover:bg-button-hover hover:text-button-hover-text text-xs py-2 px-2 h-[auto] rounded-lg items-center justify-center ${className}`}
                    >
                        {triggerIcon}
                        {triggerLabel && (
                            <span className="ml-2">{triggerLabel}</span>
                        )}
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    align="end"
                    className="bg-primary border-gray-hover"
                >
                    {items.map((action, index) => {
                        const isLoading =
                            action.loading || loadingStates[index] || false;
                        const IconComponent = action.icon;

                        return (
                            <DropdownMenuItem
                                key={index}
                                onClick={(e) =>
                                    handleItemClick(action, index, e)
                                }
                                disabled={action.disabled || isLoading}
                                className={`cursor-pointer ${
                                    action.className || ""
                                }`}
                            >
                                {isLoading ? (
                                    <div className="flex items-center gap-2">
                                        <LoadingCont
                                            isLoading={true}
                                            size="sm"
                                            color="info"
                                        />
                                        <span>{action.label}</span>
                                    </div>
                                ) : (
                                    <>
                                        {IconComponent && (
                                            <IconComponent className="mr-2 h-4 w-4" />
                                        )}
                                        {action.label}
                                    </>
                                )}
                            </DropdownMenuItem>
                        );
                    })}
                </DropdownMenuContent>
            </DropdownMenu>

            {/* Confirmation Modal */}
            {pendingAction?.action.confirmModal && (
                <ConfirmationModal
                    isOpen={confirmModalOpen}
                    onConfirm={handleConfirm}
                    onClose={handleCancel}
                    titleText={
                        pendingAction.action.confirmModal.titleText ||
                        uiStrings.confirmDialog.areYouSure[locale]
                    }
                    bodyText={pendingAction.action.confirmModal.bodyText}
                    confirmText={
                        pendingAction.action.confirmModal.confirmText ||
                        uiStrings.confirmDialog.confirm[locale]
                    }
                    closeText={
                        pendingAction.action.confirmModal.closeText || uiStrings.common.cancel[locale]
                    }
                />
            )}
        </>
    );
}
