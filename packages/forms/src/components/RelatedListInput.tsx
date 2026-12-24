"use client";

import { Modal, ModalHeader, ModalBody, Badge } from "@moix197/base-ui";
import { useState } from "react";
import { SectionBorder, SolidButton } from "@moix197/base-ui";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";
import { FaCheck } from "@react-icons/all-files/fa/FaCheck";
import { FaTimes } from "@react-icons/all-files/fa/FaTimes";
import { FaTrash } from "@react-icons/all-files/fa/FaTrash";
import { FaUserMinus } from "@react-icons/all-files/fa/FaUserMinus";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { FaEdit } from "@react-icons/all-files/fa/FaEdit";
import {
    postCall,
    shouldShowAction,
    toRenderableNode,
    useCustomActionHandler,
} from "@moix197/base-ui";
import {
    useNotificationActions,
    notificationFromResponse,
} from "@moix197/notifications";
import { getNestedValue, readProperty } from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";
import type { ComponentType } from "react";
import type { UpdateCbFn, UpdateCbOptions } from "@moix197/dashboard";
import type {
    FormsConfigMap,
    RelatedItemRow,
    RelatedListAction,
    RelatedListSection,
} from "../types";
import { toDisplayText } from "../utils";
import FormDrawer from "./FormDrawer";
import FormInline from "./FormInline";

interface RelatedListInputProps {
    existingValues: readonly RelatedItemRow[];
    category: string;
    relatedItem: RelatedListSection;
    updateCb: UpdateCbFn;
    activeTenantId: string;
    config: FormsConfigMap;
    parentId?: string;
    createNew?: (formItem: object, category: string) => Promise<void>;
    renderMode?: "standalone" | "embedded"; // For use within tabbed modals
}

// Icon mapping for dynamic action buttons
const iconMap: Record<string, ComponentType<{ className?: string }>> = {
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
    const [newItemTrigger, setNewItemTrigger] = useState<DataRecord | null>(null);
    const [showInlineForm, setShowInlineForm] = useState(false);
    const [editingItemId, setEditingItemId] = useState<string | null | undefined>(null);
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();
    const { handleAction: handleActionFromHook, loadingItems } = useCustomActionHandler({
        activeTenantId,
        category,
    });

    const itemCount = existingValues?.length || 0;

    // Get the singular name from config or use category
    const singularName =
        config?.[category]?.data?.singularName || category || uiStrings.common.item[locale];
    const pluralName =
        config?.[category]?.data?.pluralName || `${singularName}s`;

    async function handleAction(
        item: RelatedItemRow,
        action: RelatedListAction,
    ): Promise<void> {
        // Edit action - toggle inline form open/closed, no API call
        if (action.actionType === "edit") {
            setEditingItemId(editingItemId === item._id ? null : item._id);
            return;
        }
        await handleActionFromHook(item, action);
    }

    // Get status badge variant (configurable or default)
    function getStatusVariant(
        status: string,
    ): "warning" | "success" | "failure" | "gray" {
        const statusColors = relatedItem?.statusColors || {};

        // Map configured colors to Badge variants
        const colorToVariant: Record<
            string,
            "warning" | "success" | "failure" | "gray"
        > = {
            yellow: "warning",
            green: "success",
            red: "failure",
            blue: "gray",
        };

        const configuredColor = statusColors[status];
        if (configuredColor && colorToVariant[configuredColor]) {
            return colorToVariant[configuredColor];
        }

        // Fallback to default status-based variants
        switch (status) {
            case "pending":
                return "warning";
            case "accepted":
            case "active":
                return "success";
            case "declined":
            case "cancelled":
                return "failure";
            default:
                return "gray";
        }
    }

    // Get button color class
    function getButtonColor(color: string | undefined): string {
        const colorMap: Record<string, string> = {
            green: "bg-green-700 hover:bg-green-600",
            red: "bg-red-700 hover:bg-red-600",
            blue: "bg-blue-700 hover:bg-blue-600",
            yellow: "bg-yellow-700 hover:bg-yellow-600",
        };
        return colorMap[String(color)] || "bg-gray-700 hover:bg-gray-600";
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
                            <span>{uiStrings.common.add[locale]} {typeof singularName === "object" ? singularName[locale] : singularName}</span>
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
                            values: config[relatedItem.name]?.forms?.create
                                ?.values,
                        }}
                        category={relatedItem.name}
                        item={{}}
                        show={showInlineForm}
                        operationType="create"
                        resetValues={() => setShowInlineForm(false)}
                        cb={async (newItem: UpdateCbOptions) => {
                            await createNew(newItem, relatedItem.name);
                            setShowInlineForm(false);
                        }}
                    />
                </div>
            )}
            {itemCount === 0 ? (
                <div className="text-center text-secondary py-8">
                    {interpolate(uiStrings.common.noXYet[locale], { label: typeof relatedItem?.label === "object" ? relatedItem.label[locale] : (relatedItem?.label ?? "") })}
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
                                        (field, fieldIndex) => {
                                            // Columns may be bare value paths (strings): their props read as undefined.
                                            const fieldValue = readProperty(field, "value");
                                            if (
                                                fieldValue === "actions" ||
                                                readProperty(field, "type") === "quickMenu"
                                            ) {
                                                return null;
                                            }

                                            const value = getNestedValue(
                                                item,
                                                String(fieldValue),
                                            );

                                            return (
                                                <div
                                                    key={fieldIndex}
                                                    className="flex flex-col sm:flex-row justify-start sm:items-center gap-1 sm:gap-2"
                                                >
                                                    <span className="text-secondary text-sm">
                                                        {toDisplayText(readProperty(field, "key"))}:
                                                    </span>
                                                    {fieldValue ===
                                                    "status" ? (
                                                        <Badge
                                                            color={getStatusVariant(
                                                                String(value),
                                                            )}
                                                            className="text-xs"
                                                        >
                                                            {toRenderableNode(value)}
                                                        </Badge>
                                                    ) : (
                                                        <span className="text-secondary text-sm">
                                                            {toRenderableNode(value) || "-"}
                                                        </span>
                                                    )}
                                                </div>
                                            );
                                        },
                                    )}
                                </div>

                                {/* Dynamic Action Buttons from customActions config */}
                                {relatedItem?.customActions && (
                                    <div className="flex flex-col sm:flex-row gap-2 ml-4">
                                        {relatedItem.customActions
                                            .filter((action) =>
                                                shouldShowAction(item, action),
                                            )
                                            .map(
                                                (
                                                    action,
                                                    actionIndex,
                                                ) => {
                                                    const IconComponent =
                                                        typeof action.icon === "string"
                                                            ? iconMap[action.icon]
                                                            : action.icon;
                                                    return (
                                                        <SolidButton
                                                            key={actionIndex}
                                                            className={`py-2 px-3 h-auto ${
                                                                action.color
                                                                    ? getButtonColor(
                                                                          action.color,
                                                                      )
                                                                    : "bg-gray-700 hover:bg-gray-600"
                                                            }`}
                                                            onClick={() =>
                                                                handleAction(
                                                                    item,
                                                                    action,
                                                                )
                                                            }
                                                            isLoading={
                                                                loadingItems[
                                                                    String(item._id)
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
                                                                        action.color,
                                                                    ),
                                                            }}
                                                        >
                                                            {IconComponent && (
                                                                <IconComponent className="h-4 w-4" />
                                                            )}
                                                        </SolidButton>
                                                    );
                                                },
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
                                            values: config[relatedItem.name]
                                                ?.forms?.update?.values,
                                        }}
                                        category={relatedItem.name}
                                        item={item}
                                        show={true}
                                        resetValues={() =>
                                            setEditingItemId(null)
                                        }
                                        cb={async (updatedItem: UpdateCbOptions) => {
                                            const result = await postCall(
                                                "/api/update",
                                                {
                                                    data: updatedItem,
                                                    category: relatedItem.name,
                                                    id: item._id,
                                                    activeTenant: {
                                                        _id: activeTenantId,
                                                    },
                                                },
                                            );
                                            const notice =
                                                notificationFromResponse(result);
                                            showNotification(notice);
                                            if (!notice.err) {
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
                                values: config[relatedItem.name]?.forms?.create
                                    ?.values,
                            }}
                            category={relatedItem.name}
                            item={newItemTrigger}
                            operationType="create"
                            resetValues={() => setNewItemTrigger(null)}
                            cb={async (newItem: UpdateCbOptions) => {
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
                            {toDisplayText(relatedItem?.label)}
                        </span>
                        <Badge className="ml-2 text-md">{itemCount}</Badge>
                    </span>
                </SolidButton>
            </SectionBorder>
            <Modal
                show={openModal}
                dismissible
                onClose={() => setOpenModal(false)}
                size="2xl"
            >
                <ModalHeader className="uppercase">
                    <span className="flex items-center gap-3">
                        <span>{toDisplayText(relatedItem?.label)}</span>
                        <Badge className="text-sm normal-case">
                            {itemCount}
                        </Badge>
                    </span>
                </ModalHeader>
                <ModalBody>{renderListContent()}</ModalBody>
            </Modal>

            {/* FormDrawer for Adding New Items */}
            {relatedItem?.allowAddNew &&
                !relatedItem?.useInlineForm &&
                createNew && (
                    <FormDrawer
                        updateValues={{
                            name: `_create_${relatedItem.name}`,
                            values: config[relatedItem.name]?.forms?.create
                                ?.values,
                        }}
                        category={relatedItem.name}
                        item={newItemTrigger}
                        operationType="create"
                        resetValues={() => setNewItemTrigger(null)}
                        cb={async (newItem: UpdateCbOptions) => {
                            await createNew(newItem, relatedItem.name);
                            setNewItemTrigger(null);
                        }}
                    />
                )}
        </div>
    );
}

export { RelatedListInput };
