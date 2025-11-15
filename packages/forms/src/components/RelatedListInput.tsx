"use client";

import { Modal, ModalHeader, ModalBody } from "flowbite-react";
import { useState } from "react";
import { SectionBorder, SolidButton } from "@moix197/base-ui";
import { FaCheck } from "@react-icons/all-files/fa/FaCheck";
import { FaTimes } from "@react-icons/all-files/fa/FaTimes";
import { FaTrash } from "@react-icons/all-files/fa/FaTrash";
import { FaUserMinus } from "@react-icons/all-files/fa/FaUserMinus";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { FaEdit } from "@react-icons/all-files/fa/FaEdit";
import { postCall } from "@moix197/base-ui";
import { useNotificationActions } from "@moix197/notifications";
import { getNestedValue } from "@moix197/helpers";
import FormDrawer from "./FormDrawer";
import FormInline from "./FormInline";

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
      "base": "rounded-lg  bg-primary shadow-black-xs relative h-full w-full  md:h-auto",
      "inner": "relative flex max-h-[90dvh] flex-col rounded-lg bg-primary shadow dark:bg-gray-700"
    },
    "body": {
      "base": "flex-1 bg-primary overflow-auto p-6",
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

interface RelatedListInputProps {
    existingValues: any[];
    category: string;
    relatedItem: any;
    updateCb: any;
    activeTenantId: string;
    config: any;
    parentId?: string;
    createNew?: (formItem: object, category: string) => Promise<void>;
    renderMode?: "standalone" | "embedded"; // For use within tabbed modals
}

// Icon mapping for dynamic action buttons
const iconMap: Record<string, any> = {
    FaCheck,
    FaTimes,
    FaTrash,
    FaUserMinus,
    FaPlus,
    FaEdit,
};

function RelatedListInput({
    existingValues = [],
    category,
    relatedItem,
    updateCb,
    activeTenantId,
    config,
    parentId,
    createNew,
    renderMode = "standalone",
}: RelatedListInputProps) {
    const [openModal, setOpenModal] = useState(false);
    const [newItemTrigger, setNewItemTrigger] = useState<any>(null);
    const [showInlineForm, setShowInlineForm] = useState(false);
    const [loadingItems, setLoadingItems] = useState<Record<string, boolean>>(
        {}
    );
    const [editingItemId, setEditingItemId] = useState<string | null>(null);
    const { showNotification } = useNotificationActions();

    const itemCount = existingValues?.length || 0;

    // Get the singular name from config or use category
    const singularName =
        config?.[category]?.data?.singularName || category || "Item";
    const pluralName =
        config?.[category]?.data?.pluralName || `${singularName}s`;

    async function handleAction(item: any, action: any): Promise<void> {
        const itemId = item._id;

        // Edit action - toggle inline form open/closed, no API call
        if (action.actionType === "edit") {
            // Toggle: if already editing this item, close it; otherwise open it
            setEditingItemId(editingItemId === itemId ? null : itemId);
            return;
        }

        setLoadingItems((prev) => ({ ...prev, [itemId]: true }));

        try {
            let result;

            if (action.actionType === "updateField") {
                // Update specific field
                const updatedData = {
                    ...item,
                    [action.field]: action.value,
                };

                result = await postCall("/api/update", {
                    data: updatedData,
                    category,
                    id: itemId,
                    activeTenant: { _id: activeTenantId },
                });
            } else if (action.actionType === "delete") {
                // Delete item
                result = await postCall("/api/delete", {
                    category,
                    id: itemId,
                    activeTenant: { _id: activeTenantId },
                });
            }

            showNotification(result);

            // Websocket handles data refresh automatically - no need to call updateCb
        } catch (error) {
            showNotification({
                err: true,
                message: `Error performing action on ${singularName.toLowerCase()}`,
            });
        } finally {
            setLoadingItems((prev) => ({ ...prev, [itemId]: false }));
        }
    }

    // Check if action should be shown based on showWhen condition
    function shouldShowAction(item: any, action: any): boolean {
        if (!action.showWhen) return true;

        const fieldValue = getNestedValue(item, action.showWhen.field);

        if (action.showWhen.equals !== undefined) {
            return fieldValue === action.showWhen.equals;
        }

        if (action.showWhen.notEquals !== undefined) {
            return fieldValue !== action.showWhen.notEquals;
        }

        return true;
    }

    // Get status badge color (configurable or default)
    function getStatusColor(status: string): string {
        const statusColors = relatedItem?.statusColors || {};
        const colorMap: Record<string, string> = {
            yellow: "bg-yellow-500/20 text-yellow-400 border-yellow-500/50",
            green: "bg-green-500/20 text-green-400 border-green-500/50",
            red: "bg-red-500/20 text-red-400 border-red-500/50",
            blue: "bg-blue-500/20 text-blue-400 border-blue-500/50",
        };

        const configuredColor = statusColors[status];
        if (configuredColor && colorMap[configuredColor]) {
            return colorMap[configuredColor];
        }

        // Fallback to default colors
        switch (status) {
            case "pending":
                return "bg-yellow-500/20 text-yellow-400 border-yellow-500/50";
            case "accepted":
            case "active":
                return "bg-green-500/20 text-green-400 border-green-500/50";
            case "declined":
            case "cancelled":
                return "bg-red-500/20 text-red-400 border-red-500/50";
            default:
                return "bg-gray-500/20 text-gray-400 border-gray-500/50";
        }
    }

    // Get button color class
    function getButtonColor(color: string): string {
        const colorMap: Record<string, string> = {
            green: "bg-green-700 hover:bg-green-600",
            red: "bg-red-700 hover:bg-red-600",
            blue: "bg-blue-700 hover:bg-blue-600",
            yellow: "bg-yellow-700 hover:bg-yellow-600",
        };
        return colorMap[color] || "bg-gray-700 hover:bg-gray-600";
    }

    // Render list content (used in both standalone and embedded modes)
    const renderListContent = () => (
        <>
                    {/* Add New Button - hidden when inline form is open */}
                    {relatedItem?.allowAddNew && !showInlineForm && (
                        <div className="pb-6 border-gray-700">
                            <SolidButton
                                className="w-full bg-blue-700 hover:bg-blue-600"
                                onClick={() => {
                                    if (relatedItem?.useInlineForm) {
                                        setShowInlineForm(true);
                                    } else {
                                        setNewItemTrigger({});
                                    }
                                }}
                            >
                                <span className="flex items-center justify-center gap-2">
                                    <FaPlus className="h-4 w-4" />
                                    <span>Add New {singularName}</span>
                                </span>
                            </SolidButton>
                        </div>
                    )}
                    {/* Inline Form - appears when button is clicked */}
                    {relatedItem?.useInlineForm && createNew && (
                        <div className="pb-6">
                            <FormInline
                                updateValues={{
                                    name: `_create_${relatedItem.name}`,
                                    values: config[relatedItem.name]?.forms
                                        ?.new,
                                }}
                                category={relatedItem.name}
                                item={{}}
                                show={showInlineForm}
                                operationType="create"
                                resetValues={() => setShowInlineForm(false)}
                                cb={async (newItem: any) => {
                                    await createNew(
                                        newItem,
                                        relatedItem.name
                                    );
                                    setShowInlineForm(false);
                                }}
                            />
                        </div>
                    )}
                    {itemCount === 0 ? (
                        <div className="text-center text-secondary py-8">
                            No {relatedItem?.label} yet
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {existingValues.map((item, index) => (
                                <div
                                    key={item._id || index}
                                    className="flex flex-col items-center justify-between p-4 bg-primary/50 rounded-lg border border-gray-700 hover:border-gray-600 transition-colors"
                                >
                                    <div className="w-full flex items-center justify-between">
                                        <div className="flex-1 space-y-2">
                                            {relatedItem?.itemsTable?.values?.map(
                                                (
                                                    field: any,
                                                    fieldIndex: number
                                                ) => {
                                                    if (
                                                        field.value ===
                                                            "actions" ||
                                                        field.type ===
                                                            "quickMenu"
                                                    ) {
                                                        return null;
                                                    }

                                                    const value =
                                                        getNestedValue(
                                                            item,
                                                            field.value
                                                        );

                                                    return (
                                                        <div
                                                            key={fieldIndex}
                                                            className="flex flex-col sm:flex-row justify-start sm:items-center gap-1 sm:gap-2"
                                                        >
                                                            <span className="text-secondary text-sm">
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
                                                                    {value ||
                                                                        "-"}
                                                                </span>
                                                            )}
                                                        </div>
                                                    );
                                                }
                                            )}
                                        </div>

                                        {/* Dynamic Action Buttons from customActions config */}
                                        {relatedItem?.customActions && (
                                            <div className="flex flex-col sm:flex-row gap-2 ml-4">
                                                {relatedItem.customActions
                                                    .filter((action: any) =>
                                                        shouldShowAction(
                                                            item,
                                                            action
                                                        )
                                                    )
                                                    .map(
                                                        (
                                                            action: any,
                                                            actionIndex: number
                                                        ) => {
                                                            const IconComponent =
                                                                iconMap[
                                                                    action.icon
                                                                ];
                                                            return (
                                                                <SolidButton
                                                                    key={
                                                                        actionIndex
                                                                    }
                                                                    className={`py-2 px-3 h-auto ${
                                                                        action.color
                                                                            ? getButtonColor(
                                                                                  action.color
                                                                              )
                                                                            : "bg-gray-700 hover:bg-gray-600"
                                                                    }`}
                                                                    onClick={() =>
                                                                        handleAction(
                                                                            item,
                                                                            action
                                                                        )
                                                                    }
                                                                    isLoading={
                                                                        loadingItems[
                                                                            item
                                                                                ._id
                                                                        ]
                                                                    }
                                                                    checkConfirmation={
                                                                        action
                                                                            .confirmModal
                                                                            ?.active
                                                                    }
                                                                    confirmationData={{
                                                                        titleText:
                                                                            action
                                                                                .confirmModal
                                                                                ?.titleText,
                                                                        bodyText:
                                                                            action
                                                                                .confirmModal
                                                                                ?.bodyText,
                                                                        confirmText:
                                                                            action
                                                                                .confirmModal
                                                                                ?.confirmText,
                                                                        closeText:
                                                                            action
                                                                                .confirmModal
                                                                                ?.closeText,
                                                                        actionColor:
                                                                            getButtonColor(
                                                                                action.color
                                                                            ),
                                                                    }}
                                                                >
                                                                    {IconComponent && (
                                                                        <IconComponent className="h-4 w-4" />
                                                                    )}
                                                                </SolidButton>
                                                            );
                                                        }
                                                    )}
                                            </div>
                                        )}
                                    </div>
                                    {/* Inline Edit Form - same pattern as "Add New" */}
                                    {editingItemId === item._id && (
                                        <div className="w-full mt-4 pt-4">
                                            <FormInline
                                                updateValues={{
                                                    name: relatedItem.name,
                                                    values: config[
                                                        relatedItem.name
                                                    ]?.forms?.update?.values,
                                                }}
                                                category={relatedItem.name}
                                                item={item}
                                                show={true}
                                                resetValues={() =>
                                                    setEditingItemId(null)
                                                }
                                                cb={async (
                                                    updatedItem: any
                                                ) => {
                                                    const result =
                                                        await postCall(
                                                            "/api/update",
                                                            {
                                                                data: updatedItem,
                                                                category:
                                                                    relatedItem.name,
                                                                id: item._id,
                                                                activeTenant: {
                                                                    _id: activeTenantId,
                                                                },
                                                            }
                                                        );
                                                    showNotification(result);
                                                    if (!result?.err) {
                                                        setEditingItemId(null);
                                                        // Websocket handles data refresh automatically
                                                    }
                                                }}
                                            />
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
        </>
    );

    // Embedded mode - just render content without wrapper
    if (renderMode === "embedded") {
        return (
            <div className="w-full">
                {renderListContent()}
                {/* FormDrawer for Adding New Items */}
                {relatedItem?.allowAddNew &&
                    !relatedItem?.useInlineForm &&
                    createNew && (
                        <FormDrawer
                            updateValues={{
                                name: `_create_${relatedItem.name}`,
                                values: config[relatedItem.name]?.forms?.new,
                            }}
                            category={relatedItem.name}
                            item={newItemTrigger}
                            operationType="create"
                            resetValues={() => setNewItemTrigger(null)}
                            cb={async (newItem: any) => {
                                await createNew(newItem, relatedItem.name);
                                setNewItemTrigger(null);
                            }}
                        />
                    )}
            </div>
        );
    }

    // Standalone mode - render with button and modal
    return (
        <div className="w-full">
            <SectionBorder>
                <SolidButton
                    className="w-full bg-fourth"
                    onClick={() => setOpenModal(true)}
                >
                    <span className="flex justify-between items-center w-full text-secondary hover:text-primary dark:hover:text-secondary">
                        <span>
                            <span className="text-[10px] ">review </span>
                            {relatedItem?.label}
                        </span>
                        <span className="ml-2 px-3 py-1 bg-primary rounded-full text-md text-secondary">
                            {itemCount}
                        </span>
                    </span>
                </SolidButton>
            </SectionBorder>
            <Modal
                theme={theme}
                show={openModal}
                dismissible
                onClose={() => setOpenModal(false)}
                className="z-10"
                size="2xl"
            >
                <ModalHeader className="uppercase">
                    {relatedItem?.label} ({itemCount})
                </ModalHeader>
                <ModalBody>
                    {renderListContent()}
                </ModalBody>
            </Modal>

            {/* FormDrawer for Adding New Items */}
            {relatedItem?.allowAddNew &&
                !relatedItem?.useInlineForm &&
                createNew && (
                    <FormDrawer
                        updateValues={{
                            name: `_create_${relatedItem.name}`,
                            values: config[relatedItem.name]?.forms?.new,
                        }}
                        category={relatedItem.name}
                        item={newItemTrigger}
                        operationType="create"
                        resetValues={() => setNewItemTrigger(null)}
                        cb={async (newItem: any) => {
                            await createNew(newItem, relatedItem.name);
                            setNewItemTrigger(null);
                        }}
                    />
                )}
        </div>
    );
}

export { RelatedListInput };
