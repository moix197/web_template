"use client";

import { Modal, ModalHeader, ModalBody } from "flowbite-react";
import { useState } from "react";
import { SolidButton } from "@moix197/base-ui";
import { FaCheck } from "@react-icons/all-files/fa/FaCheck";
import { FaTimes } from "@react-icons/all-files/fa/FaTimes";
import { postCall } from "@moix197/base-ui";
import { useNotifications } from "@moix197/notifications";
import { getNestedValue } from "@moix197/helpers";

//prettier-ignore
const theme = {
    "root": {
      "base": "fixed inset-x-0 top-0 z-40 h-screen overflow-y-auto overflow-x-hidden md:inset-0 md:h-full",
      "show": {
        "on": "flex bg-gray-900/80 cursor",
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
      "base": "rounded-lg  bg-primary shadow-black relative h-full w-full  md:h-auto",
      "inner": "relative flex max-h-[90dvh] flex-col rounded-lg bg-primary shadow dark:bg-gray-700"
    },
    "body": {
      "base": "flex-1 bg-primary overflow-auto p-6",
      "popup": "pt-0"
    },
    "header": {
      "base": "flex items-start  bg-primary justify-between rounded-t border-b p-5 dark:border-gray-600",
      "popup": "border-b-0 p-2",
      "title": "text-xl font-medium text-secondary dark:text-white",
      "close": {
        "base": "!cursor-pointer ml-auto inline-flex items-center rounded-lg bg-transparent p-1.5 text-sm text-gray-400 hover:bg-gray-200 hover:text-secondary dark:hover:bg-gray-600 dark:hover:text-white",
        "icon": "h-5 w-5"
      }
    },
    "footer": {
      "base": "flex items-center space-x-2 rounded-b border-gray-200 p-6 dark:border-gray-600",
      "popup": "border-t"
    }
  }

interface RelatedListInputProps {
    existingValues: any[];
    category: string;
    relatedItem: any;
    updateCb: any;
    activeTenantId: string;
    config: any;
}

function RelatedListInput({
    existingValues = [],
    category,
    relatedItem,
    updateCb,
    activeTenantId,
    config,
}: RelatedListInputProps) {
    const [openModal, setOpenModal] = useState(false);
    const [loadingItems, setLoadingItems] = useState<Record<string, boolean>>(
        {}
    );
    const { showNotification } = useNotifications();

    const itemCount = existingValues?.length || 0;

    // Get the singular name from config or use category
    const singularName =
        config?.[category]?.data?.singularName || category || "Item";
    const pluralName =
        config?.[category]?.data?.pluralName || `${singularName}s`;

    async function handleAction(
        item: any,
        action: "accepted" | "declined"
    ): Promise<void> {
        const itemId = item._id;
        setLoadingItems((prev) => ({ ...prev, [itemId]: true }));

        try {
            const updatedData = {
                ...item,
                status: action,
            };

            const result = await postCall("/api/update", {
                data: updatedData,
                category,
                id: itemId,
                activeTenant: { _id: activeTenantId },
            });

            showNotification(result);

            if (!result?.err) {
                // Call the parent update callback to refresh data
                await updateCb?.();
            }
        } catch (error) {
            showNotification({
                err: true,
                message: `Error updating ${singularName.toLowerCase()}`,
            });
        } finally {
            setLoadingItems((prev) => ({ ...prev, [itemId]: false }));
        }
    }

    // Get status badge color
    function getStatusColor(status: string): string {
        switch (status) {
            case "pending":
                return "bg-yellow-500/20 text-yellow-400 border-yellow-500/50";
            case "accepted":
                return "bg-green-500/20 text-green-400 border-green-500/50";
            case "declined":
                return "bg-red-500/20 text-red-400 border-red-500/50";
            default:
                return "bg-gray-500/20 text-gray-400 border-gray-500/50";
        }
    }

    console.log("existingValues", existingValues);

    return (
        <div className="w-full">
            <SolidButton
                className="w-full bg-gray-700"
                onClick={() => setOpenModal(true)}
            >
                <span className="flex justify-between items-center w-full">
                    <span>
                        <span className="text-[10px] ">review </span>
                        {relatedItem?.label}
                    </span>
                    <span className="ml-2 px-3 py-1 bg-gray-900 rounded-full text-md">
                        {itemCount}
                    </span>
                </span>
            </SolidButton>

            <Modal
                theme={theme}
                show={openModal}
                dismissible
                onClose={() => setOpenModal(false)}
                size="2xl"
            >
                <ModalHeader className="uppercase">
                    {relatedItem?.label} ({itemCount})
                </ModalHeader>
                <ModalBody>
                    {itemCount === 0 ? (
                        <div className="text-center text-gray-400 py-8">
                            No {relatedItem?.label} yet
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {existingValues.map((item, index) => (
                                <div
                                    key={item._id || index}
                                    className="flex items-center justify-between p-4 bg-gray-800/50 rounded-lg border border-gray-700 hover:border-gray-600 transition-colors"
                                >
                                    <div className="flex-1 space-y-2">
                                        {relatedItem?.itemsTable?.values?.map(
                                            (
                                                field: any,
                                                fieldIndex: number
                                            ) => {
                                                if (
                                                    field.value === "actions" ||
                                                    field.type === "quickMenu"
                                                ) {
                                                    return null;
                                                }

                                                const value = getNestedValue(
                                                    item,
                                                    field.value
                                                );

                                                return (
                                                    <div
                                                        key={fieldIndex}
                                                        className="flex flex-col sm:flex-row justify-start sm:items-center gap-1 sm:gap-2"
                                                    >
                                                        <span className="text-gray-400 text-sm">
                                                            {field.key}:
                                                        </span>
                                                        {field.value ===
                                                        "status" ? (
                                                            <span
                                                                className={`px-2 w-min py-0.5 rounded border text-xs font-medium ${getStatusColor(
                                                                    value
                                                                )}`}
                                                            >
                                                                {value}
                                                            </span>
                                                        ) : (
                                                            <span className="text-secondary text-sm">
                                                                {value || "-"}
                                                            </span>
                                                        )}
                                                    </div>
                                                );
                                            }
                                        )}
                                    </div>

                                    {/* Action Buttons - Only show for pending status */}
                                    {item.status === "pending" && (
                                        <div className="flex flex-col sm:flex-row gap-2 ml-4">
                                            <SolidButton
                                                className="py-2 px-3 h-auto bg-red-700 hover:bg-red-600"
                                                onClick={() =>
                                                    handleAction(
                                                        item,
                                                        "declined"
                                                    )
                                                }
                                                isLoading={
                                                    loadingItems[item._id]
                                                }
                                            >
                                                <FaTimes className="h-4 w-4" />
                                            </SolidButton>
                                            <SolidButton
                                                className="py-2 px-3 h-auto bg-green-700 hover:bg-green-600"
                                                onClick={() =>
                                                    handleAction(
                                                        item,
                                                        "accepted"
                                                    )
                                                }
                                                isLoading={
                                                    loadingItems[item._id]
                                                }
                                            >
                                                <FaCheck className="h-4 w-4" />
                                            </SolidButton>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </ModalBody>
            </Modal>
        </div>
    );
}

export { RelatedListInput };
