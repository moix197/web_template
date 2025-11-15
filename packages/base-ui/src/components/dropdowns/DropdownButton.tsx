"use client";

import { Dropdown, DropdownItem } from "flowbite-react";
import { HiDotsVertical } from "@react-icons/all-files/hi/HiDotsVertical";
import { LoadingCont } from "../loaders/LoadingCont";
import { useState } from "react";
import { ConfirmationModal } from "../modals/ConfirmationModal";

// prettier-ignore
const theme = {
    "arrowIcon": "ml-2 h-4 w-4",
    "content": "py-1 focus:outline-none bg-primary dark:bg-primary border border-gray-700 rounded-lg shadow-lg",
    "floating": {
        "animation": "transition-opacity",
        "arrow": {
            "base": "absolute z-10 h-2 w-2 rotate-45",
            "style": {
                "dark": "bg-primary dark:bg-primary",
                "light": "bg-primary",
                "auto": "bg-primary dark:bg-primary"
            },
            "placement": "-4px"
        },
        "base": "z-50 w-fit divide-y divide-gray-100 rounded shadow focus:outline-none bg-primary dark:bg-primary",
        "content": "py-1 text-sm text-gray-700 dark:text-gray-200",
        "divider": "my-1 h-px bg-gray-100 dark:bg-gray-600",
        "header": "block px-4 py-2 text-sm text-gray-700 dark:text-gray-200",
        "hidden": "invisible opacity-0",
        "item": {
            "container": "",
            "base": "flex w-full cursor-pointer items-center justify-start px-4 py-2 text-sm text-gray-700 hover:bg-gray-600 focus:bg-gray-100 focus:outline-none dark:text-gray-200 dark:hover:bg-gray-600 dark:hover:text-secondary dark:focus:bg-gray-600 dark:focus:text-secondary disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent",
            "icon": "mr-2 h-4 w-4"
        },
        "style": {
            "dark": "bg-primary dark:bg-primary text-secondary dark:text-secondary",
            "light": "bg-primary text-secondary",
            "auto": "bg-primary dark:bg-primary text-secondary dark:text-secondary"
        },
        "target": "w-fit"
    },
    "inlineWrapper": "flex items-center"
};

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
    popoverText = "More actions",
}: DropdownButtonProps) {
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
            await action.onClick(e as React.MouseEvent);
        } catch (error) {
            console.error("Error executing dropdown action:", error);
        } finally {
            setLoadingStates((prev) => ({ ...prev, [index]: false }));
        }
    };

    const handleConfirm = async (e: React.MouseEvent) => {
        if (pendingAction) {
            await executeAction(
                pendingAction.action,
                pendingAction.index,
                e
            );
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
            <Dropdown
                theme={theme}
                label=""
                dismissOnClick={true}
                renderTrigger={() => (
                    <button
                        type="button"
                        title={popoverText}
                        className={`py-2 px-2 h-[auto] bg-third-dark hover:bg-third rounded-lg flex items-center justify-center ${className}`}
                    >
                        {triggerIcon}
                        {triggerLabel && (
                            <span className="ml-2">{triggerLabel}</span>
                        )}
                    </button>
                )}
            >
                {items.map((action, index) => {
                    const isLoading =
                        action.loading || loadingStates[index] || false;

                    // Only include icon prop if we have a valid icon component
                    const iconProp =
                        !isLoading &&
                        action.icon &&
                        typeof action.icon === "function"
                            ? { icon: action.icon as any }
                            : {};

                    return (
                        <DropdownItem
                            key={index}
                            {...iconProp}
                            onClick={() => handleItemClick(action, index, null)}
                            disabled={action.disabled || isLoading}
                            className={action.className}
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
                                action.label
                            )}
                        </DropdownItem>
                    );
                })}
            </Dropdown>

            {/* Confirmation Modal */}
            {pendingAction?.action.confirmModal && (
                <ConfirmationModal
                    isOpen={confirmModalOpen}
                    onConfirm={handleConfirm}
                    onClose={handleCancel}
                    titleText={
                        pendingAction.action.confirmModal.titleText ||
                        "Are you sure?"
                    }
                    bodyText={pendingAction.action.confirmModal.bodyText}
                    confirmText={
                        pendingAction.action.confirmModal.confirmText ||
                        "Confirm"
                    }
                    closeText={
                        pendingAction.action.confirmModal.closeText || "Cancel"
                    }
                />
            )}
        </>
    );
}
