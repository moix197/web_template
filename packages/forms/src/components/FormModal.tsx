"use client";

import { Modal, ModalHeader, ModalBody } from "flowbite-react";
import { useState } from "react";
import { SolidButton, postCall } from "@moix197/base-ui";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { GeneralTab } from "@moix197/dashboard";
import { useNotificationActions } from "@moix197/notifications";

//prettier-ignore
const theme = {
    "root": {
      "base": "fixed inset-x-0 top-0 z-40 h-screen overflow-y-auto overflow-x-hidden md:inset-0 md:h-full",
      "show": {
        "on": "flex bg-primary/80 cursor",
        "off": "hidden"
      },
      "sizes": {
        "sm": "max-w-sm",
        "md": "max-w-md",
        "lg": "max-w-lg",
        "xl": "max-w-xl",
        "2xl": "max-w-2xl",
        "3xl": "max-w-3xl",
        "4xl": "max-w-4xl",
        "5xl": "max-w-5xl",
        "6xl": "max-w-6xl",
        "7xl": "max-w-7xl"
      },
      "positions": {
        "top-left": "items-start justify-start",
        "top-center": "items-start justify-center",
        "top-right": "items-start justify-end",
        "center-left": "items-center justify-start",
        "center": "items-center justify-center",
        "center-right": "items-center justify-end",
        "bottom-right": "items-end justify-end",
        "bottom-center": "items-end justify-center",
        "bottom-left": "items-end justify-start"
      }
    },
    "content": {
      "base": "rounded-lg  bg-primary shadow-black-xs dark:shadow-black-xs relative h-full w-full  md:h-auto",
      "inner": "relative flex max-h-[90dvh] flex-col rounded-lg bg-primary shadow dark:bg-gray-700"
    },
    "body": {
      "base": "flex-1 bg-primary overflow-auto p-0 pt-4",
      "popup": "pt-0"
    },
    "header": {
      "base": "flex items-start  bg-primary justify-between rounded-t border-b p-5 dark:border-gray-600",
      "popup": "border-b-0 p-2",
      "title": "text-xl font-medium text-secondary dark:text-secondary",
      "close": {
        "base": "!cursor-pointer ml-auto inline-flex items-center rounded-lg bg-transparent p-1.5 text-sm text-gray-400 hover:bg-gray-200 hover:text-secondary dark:hover:bg-gray-600 dark:hover:text-secondary",
        "icon": "h-5 w-5"
      }
    },
    "footer": {
      "base": "flex items-center space-x-2 rounded-b border-gray-200 p-6 dark:border-gray-600",
      "popup": "border-t"
    }
  }

interface FormModalProps {
    itemValues: any;
    category?: string;
    sectionTitle?: string;
    cb?: (newItem: any) => void;
    itemName?: string;
    // NEW: Controlled mode props
    show?: boolean;
    onClose?: () => void;
    activeTenant?: any;
    autoCreate?: boolean;
    onItemCreated?: (item: any) => void;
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
        | "7xl";
    hideHeader?: boolean;
    config?: any;
    activeTenantId?: string;
}

function FormModal({
    itemValues,
    category,
    cb,
    itemName,
    sectionTitle,
    show,
    onClose,
    activeTenant,
    autoCreate = false,
    onItemCreated,
    size = "xl",
    hideHeader = false,
    config,
    activeTenantId,
}: FormModalProps) {
    const { showNotification } = useNotificationActions();
    const [internalShow, setInternalShow] = useState(false);
    const [isCreating, setIsCreating] = useState(false);

    // Controlled mode: use external show prop
    // Uncontrolled mode: use internal state
    const isOpen = show !== undefined ? show : internalShow;

    const handleClose = () => {
        if (onClose) {
            onClose(); // Controlled: notify parent
        } else {
            setInternalShow(false); // Uncontrolled: manage own state
        }
    };

    const handleOpen = () => {
        if (show === undefined) {
            setInternalShow(true); // Only for uncontrolled mode
        }
    };

    async function handleFormSubmit(formData: any) {
        // If autoCreate enabled, call /api/create
        if (autoCreate && category && activeTenant) {
            setIsCreating(true);

            const result = await postCall("/api/create", {
                category,
                activeTenant,
                data: formData,
            });

            showNotification(result);

            if (!result.err && result.value) {
                // Return created item to parent
                onItemCreated?.(result.value);

                // Close modal on success
                handleClose();
            }

            setIsCreating(false);
            return result;
        }

        // Fallback: use custom callback (existing behavior)
        if (cb) {
            const result = await cb(formData);
            return result;
        }
    }

    return (
        <div className="w-full">
            {/* Show header section with title and small button (default) */}
            {!hideHeader && (
                <div className="w-full flex justify-between items-center">
                    {/*<h4 className="text-md font-medium text-secondary uppercase">
                        {sectionTitle}{" "}
                    </h4> */}
                    <SolidButton
                        className="md:w-auto group bg-third-dark hover:bg-third"
                        onClick={handleOpen}
                        popoverText={`Add New ${itemName}`}
                    >
                        <span className="flex justify-center items-center">
                            <FaPlus className="w-4 h-4 inline-block group-hover:animate-wiggle" />
                        </span>
                    </SolidButton>
                </div>
            )}

            {/* Show just full-width button when hideHeader=true AND uncontrolled */}
            {hideHeader && show === undefined && (
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        handleOpen();
                    }}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-blue-700 hover:bg-blue-600 text-white rounded-lg transition-colors"
                >
                    <FaPlus className="h-4 w-4" />
                    <span>Create New {itemName}</span>
                </button>
            )}

            <Modal
                theme={theme}
                show={isOpen}
                dismissible
                onClose={handleClose}
                size={size}
            >
                <ModalHeader className="uppercase">
                    {sectionTitle || `New ${itemName}`}
                </ModalHeader>
                <ModalBody>
                    {itemValues && (
                        <GeneralTab
                            formValues={itemValues}
                            resetFormOnSubmit={true}
                            activationToggle={
                                itemValues?.hasSepareteActivationToggle
                            }
                            isCollapsible={false}
                            activationList={itemValues?.activationList}
                            category={category}
                            btnText={autoCreate ? "Create" : "ADD"}
                            operationType="create"
                            updateCb={handleFormSubmit}
                            config={config}
                            activeTenantId={activeTenantId}
                        />
                    )}
                </ModalBody>
            </Modal>
        </div>
    );
}

export default FormModal;
