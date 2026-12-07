"use client";

import { SolidButton } from "../buttons/GeneralButtons";
import { useContext, useState } from "react";
import type { ComponentType } from "react";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";
import { IoChevronUpOutline } from "@react-icons/all-files/io5/IoChevronUpOutline";
import { IoChevronDownOutline } from "@react-icons/all-files/io5/IoChevronDownOutline";
import { AiOutlineDelete } from "@react-icons/all-files/ai/AiOutlineDelete";
import { FaTasks } from "@react-icons/all-files/fa/FaTasks";
import { FaCheck } from "@react-icons/all-files/fa/FaCheck";
import { FaTimes } from "@react-icons/all-files/fa/FaTimes";
import { FaPaperPlane } from "@react-icons/all-files/fa/FaPaperPlane";
import { FaRedo } from "@react-icons/all-files/fa/FaRedo";
import { MdEdit } from "@react-icons/all-files/md/MdEdit";
import { FaEye } from "@react-icons/all-files/fa/FaEye";
import { FaExternalLinkAlt } from "@react-icons/all-files/fa/FaExternalLinkAlt";
import { FaUnlink } from "@react-icons/all-files/fa/FaUnlink";
import { HiDotsVertical } from "@react-icons/all-files/hi/HiDotsVertical";

const iconMap: Record<string, ComponentType<{ className?: string }>> = {
    FaTasks,
    FaCheck,
    FaTimes,
    FaPaperPlane,
    FaRedo,
    MdEdit,
    FaEye,
    FaUnlink,
};
import { useNotificationActions } from "@moix197/notifications";
import {
    shouldDisableAction,
    isTouchDevice,
    isRecord,
    readProperty,
} from "@moix197/helpers";
import type { CustomActionValueMappingDef, DataRecord } from "@moix197/helpers";
import type {
    ActionItem,
    QuickMenuAction,
    QuickMenuConfig,
} from "../../types/customActions";
import { DashboardDataContext, prefetchItemBundle } from "@moix197/dashboard";
import { shouldShowAction } from "../../helpers/shouldShowAction";
import { useCustomActionHandler } from "../../helpers/useCustomActionHandler";
import {
    DropdownButton,
    type DropdownAction,
} from "../dropdowns/DropdownButton";

type ItemRecord = DataRecord;

/** The parent values (a record, a nested list section's rows, or `null`); read only through `getNestedValue`. */
type ParentValues = DataRecord | readonly DataRecord[] | null;

// Config mappings are readonly in the config types, but `transformSegmentToTaskData`
// writes the rendered template into `staticValue` of the live mapping object.
type FieldMapping = {
    -readonly [K in keyof CustomActionValueMappingDef]: CustomActionValueMappingDef[K];
};

interface HookConfig {
    readonly valuesToUseForNewItem?: readonly FieldMapping[];
}

interface QuickMenuWithIconsProps<TItem extends ActionItem = ActionItem> {
    item: TItem;
    category?: string;
    activeTenantId?: string;
    config: QuickMenuConfig | null | undefined;
    existingValues?: ParentValues;
    relatedDataByCategory?: Readonly<Partial<Record<string, readonly unknown[]>>>;
    customActions?: readonly QuickMenuAction[];
    // Optional built-in action callbacks — callers may pass null or undefined
    deleteItemCb?: ((item: TItem) => void | Promise<void>) | null;
    editItemCb?: ((e?: React.MouseEvent<HTMLButtonElement | HTMLAnchorElement>) => void) | null;
    moveItemCb?: ((item: TItem, direction: "up" | "down") => void | Promise<void>) | null;
    itemsLength?: number;
    itemIndex?: number;
    sourceConfig?: string;
    sourceField?: string;
    useDrawerToUpdate?: boolean;
    display?: { moveItem?: boolean; [key: string]: unknown } | null;
    itemUrl?: string | null;
}

function QuickMenuWithIcons<TItem extends ActionItem = ActionItem>({
    item,
    deleteItemCb,
    editItemCb,
    moveItemCb,
    itemsLength = 0,
    itemIndex = 0,
    customActions = [],
    // New props for custom action context
    sourceConfig,
    sourceField,
    category,
    config,
    existingValues,
    activeTenantId,
    relatedDataByCategory = {},
    useDrawerToUpdate = false,
    display,
    itemUrl,
}: QuickMenuWithIconsProps<TItem>) {
    const [delLoading, setdelLoading] = useState(false);
    const [moveLoading, setMoveLoading] = useState(false);
    const [customLoading, setCustomLoading] = useState<Record<number, boolean>>({});
    const { locale } = useLocale();
    const { showNotification } = useNotificationActions();
    const { handleAction: handleCustomAction, loadingItems: customActionLoadingItems } = useCustomActionHandler({
        activeTenantId: activeTenantId || "",
        category: category || "",
    });
    const { bulkFetch } = useContext(DashboardDataContext);

    // Detect if device supports touch (mobile/tablet) for prefetch event
    const isTouch = isTouchDevice();

    // Helper function to transform segment data to task data based on config
    function transformSegmentToTaskData(
        segmentData: ItemRecord,
        hookConfig: HookConfig
    ) {
        const transformedData: ItemRecord = {};

        // Use configurable field mapping if available
        if (hookConfig.valuesToUseForNewItem) {
            hookConfig.valuesToUseForNewItem.forEach((mapping: FieldMapping) => {
                if (mapping.dynamicVariablesValue) {
                    mapping.staticValue = renderTemplate(
                        mapping.dynamicVariablesValue,
                        [segmentData, existingValues]
                    );
                }

                if (mapping.staticValue !== undefined) {
                    // Handle static values like { keyForNewItem: 'status', staticValue: 'todo' }
                    setNestedValue(
                        transformedData,
                        mapping.keyForNewItem,
                        mapping.staticValue
                    );
                } else if (mapping.keyToGetValueFrom) {
                    // Handle field mapping like { keyForNewItem: 'event.startAt', keyToGetValueFrom: 'startAt' }
                    const value = getNestedValue(
                        mapping.useDataFromParent
                            ? existingValues
                            : segmentData,
                        mapping.keyToGetValueFrom
                    );
                    if (value !== undefined) {
                        setNestedValue(
                            transformedData,
                            mapping.keyForNewItem,
                            value
                        );
                    }
                }
            });
        }

        return transformedData;
    }

    function renderTemplate(
        template: string,
        sources: (ItemRecord | ParentValues | undefined)[]
    ): string {
        return template.replace(/\{([^}]+)\}/g, (_, path) => {
            for (const src of sources) {
                const value = getNestedValue(src, path);
                if (value !== undefined) return String(value);
            }
            return ""; // if not found in any object
        });
    }

    // Helper to get nested values (e.g., location.name)
    function getNestedValue(obj: ItemRecord | ParentValues | undefined, path?: string): unknown {
        if (!path || !obj) return undefined;
        return path
            .split(".")
            .reduce<unknown>((current, key) => readProperty(current, key), obj);
    }

    // Helper to set nested values
    function setNestedValue(obj: ItemRecord, path: string, value: unknown) {
        if (!path) return;
        const keys = path.split(".");
        const lastKey = keys.pop();
        if (!lastKey) return;
        const target = keys.reduce<ItemRecord>((current, key) => {
            if (!(key in current)) current[key] = {};
            const next = current[key];
            // A non-object intermediate made the old write throw a TypeError as well.
            if (!isRecord(next)) {
                throw new TypeError(`Cannot set "${path}": "${key}" is not an object`);
            }
            return next;
        }, obj);
        target[lastKey] = value;
    }

    // Check if user has any editable fields (not disabled/readOnly)
    const canEdit =
        config?.[category!]?.forms?.update?.values?.some(
            (field) => !field.disabled && !field.readOnly
        ) ?? true; // Default to true if config not available

    // Prefetch handler for edit button (main item + related items).
    // Passes the full list-row `item` (not just `_id`) so
    // `prefetchItemBundle` can resolve any `passedValue`-dependent
    // related entries at hover time against the same document the
    // detail page will use as `parentItemData`.
    // Note: Route prefetch (RSC payload) is now automatic in SolidButton
    const handleItemPrefetch = () => {
        if (!category || !item?._id) return;
        prefetchItemBundle(bulkFetch, { category, item, config });
    };

    // Build array of all possible actions (excluding edit button)
    const allActions: Array<DropdownAction & { priority: number }> = [];

    // External link action (priority 1 - highest for inline slot)
    if (itemUrl && useDrawerToUpdate) {
        allActions.push({
            priority: 1,
            icon: FaExternalLinkAlt,
            label: interpolate(uiStrings.quickMenu.openFull[locale], { category: category ?? "" }),
            onClick: async (e) => {
                // This will be rendered as a link, not used
            },
            popoverText: interpolate(uiStrings.quickMenu.openFull[locale], { category: category ?? "" }),
        });
    }

    // Delete action (priority 2)
    if (deleteItemCb) {
        allActions.push({
            priority: 2,
            icon: AiOutlineDelete,
            label: uiStrings.common.delete[locale],
            loading: delLoading,
            onClick: async (e) => {
                e.stopPropagation();
                e.preventDefault();
                setdelLoading(true);
                await deleteItemCb(item);
                setdelLoading(false);
            },
            confirmModal: {
                titleText: uiStrings.confirmDialog.areYouSureDelete[locale],
                confirmText: uiStrings.confirmDialog.yesImSure[locale],
                closeText: uiStrings.confirmDialog.noCancel[locale],
            },
            popoverText: uiStrings.common.delete[locale],
        });
    }

    // Move Up action (priority 3)
    if (display?.moveItem && moveItemCb && itemsLength > 1 && itemIndex > 0) {
        allActions.push({
            priority: 3,
            icon: IoChevronUpOutline,
            label: uiStrings.quickMenu.moveUp[locale],
            loading: moveLoading,
            onClick: async (e) => {
                e.stopPropagation();
                e.preventDefault();
                setMoveLoading(true);
                await moveItemCb(item, "up");
                setMoveLoading(false);
            },
            popoverText: uiStrings.quickMenu.moveUp[locale],
        });
    }

    // Move Down action (priority 4)
    if (
        display?.moveItem &&
        moveItemCb &&
        itemsLength > 1 &&
        itemsLength - 1 !== itemIndex
    ) {
        allActions.push({
            priority: 4,
            icon: IoChevronDownOutline,
            label: uiStrings.quickMenu.moveDown[locale],
            loading: moveLoading,
            onClick: async (e) => {
                e.stopPropagation();
                e.preventDefault();
                setMoveLoading(true);
                await moveItemCb(item, "down");
                setMoveLoading(false);
            },
            popoverText: uiStrings.quickMenu.moveDown[locale],
        });
    }

    // Custom actions (priority 5+)
    if (customActions?.length > 0) {
        customActions.forEach((action, actionIndex) => {
            // Skip actions that don't match showWhen condition
            if (!shouldShowAction(item, action)) return;

            const isDisabled = shouldDisableAction(
                action,
                item,
                relatedDataByCategory,
                null
            );

            const displayConfig =
                isDisabled && action.disabledState
                    ? { ...action, ...action.disabledState }
                    : action;

            allActions.push({
                priority: 5 + actionIndex,
                icon:
                    typeof action.icon === "string"
                        ? (iconMap[action.icon] ?? FaTasks)
                        : (typeof action.icon === "function" ? action.icon : FaTasks),
                label: displayConfig.title || displayConfig.label || uiStrings.quickMenu.action[locale],
                loading: (action.actionType === "updateField" || action.actionType === "delete" || action.actionType === "backendAction")
                    ? customActionLoadingItems[String(item._id)] || false
                    : customLoading[actionIndex] || false,
                disabled: isDisabled,
                onClick: async (e) => {
                    e.stopPropagation();
                    e.preventDefault();

                    try {
                        if (action.actionType === "updateField" || action.actionType === "delete" || action.actionType === "backendAction") {
                            await handleCustomAction(item, action);
                        } else if ("hookType" in action && action.hookType) {
                            setCustomLoading((prev) => ({
                                ...prev,
                                [actionIndex]: true,
                            }));

                            const configName =
                                action.sourceConfig || sourceConfig || category || "";
                            const hookConfig =
                                config?.[configName]?.customActionHooks?.[
                                    action.hookType
                                ];

                            if (!hookConfig) {
                                throw new Error(
                                    `Hook config '${action.hookType}' not found in '${configName}'`
                                );
                            }

                            const transformedTaskData =
                                transformSegmentToTaskData(item, hookConfig);

                            const response = await fetch("/api/create", {
                                method: "POST",
                                headers: {
                                    "Content-Type": "application/json",
                                },
                                body: JSON.stringify({
                                    category: action.targetCategory || "tasks",
                                    data: transformedTaskData,
                                    activeTenant: {
                                        _id: activeTenantId,
                                    },
                                }),
                            });

                            const result = await response.json();
                            showNotification(result);

                            setCustomLoading((prev) => ({
                                ...prev,
                                [actionIndex]: false,
                            }));
                        } else if ("onClick" in action && action.onClick) {
                            await action.onClick(item, itemIndex);
                        }
                    } catch (error) {
                        console.error(`Error executing custom action:`, error);
                        showNotification({
                            err: true,
                            message: `Error: ${error instanceof Error ? error.message : String(error)}`,
                        });
                        setCustomLoading((prev) => ({
                            ...prev,
                            [actionIndex]: false,
                        }));
                    }
                },
                confirmModal: !isDisabled
                    ? displayConfig?.confirmModal
                        ? {
                              titleText: displayConfig.confirmModal.titleText,
                              confirmText:
                                  displayConfig.confirmModal.confirmText,
                              closeText: displayConfig.confirmModal.closeText,
                          }
                        : undefined
                    : undefined,
                popoverText: displayConfig?.popoverText,
            });
        });
    }

    // Sort by priority
    allActions.sort((a, b) => a.priority - b.priority);

    // Split: max 2 actions inline, rest in dropdown
    const maxInlineActions = 2;
    const inlineActions = allActions.slice(0, maxInlineActions);
    const dropdownActions = allActions.slice(maxInlineActions);

    // Helper to render an action button
    const renderActionButton = (
        action: DropdownAction & { priority: number }
    ) => {
        // Special case: external link needs href
        if (action.priority === 1 && itemUrl && useDrawerToUpdate) {
            return (
                <SolidButton
                    href={`${itemUrl}${item?.seqId ?? item?._id}`}
                    popoverText={action.popoverText}
                    className="py-2 px-2 h-[auto] bg-third-dark/80 dark:bg-third-darker hover:bg-third-dark hover:animate-wiggle"
                >
                    <FaExternalLinkAlt className="h-4 w-4" />
                </SolidButton>
            );
        }

        // Regular action button
        return (
            <SolidButton
                spinner={{
                    className: `bg-primary`,
                    color: "info",
                }}
                popoverText={action.popoverText}
                checkConfirmation={!!action.confirmModal}
                isLoading={action.loading}
                disabled={action.disabled}
                onClick={action.onClick}
                confirmationData={
                    action.confirmModal
                        ? {
                              titleText:
                                  action.confirmModal.titleText ||
                                  uiStrings.confirmDialog.areYouSure[locale],
                              confirmText:
                                  action.confirmModal.confirmText ||
                                  uiStrings.confirmDialog.yesImSure[locale],
                              closeText:
                                  action.confirmModal.closeText || uiStrings.confirmDialog.noCancel[locale],
                          }
                        : undefined
                }
                className="py-2 px-2 h-[auto] bg-third-dark/80 dark:bg-third-darker hover:bg-third-dark hover:animate-wiggle"
            >
                {action.icon && <action.icon className="h-4 w-4" />}
            </SolidButton>
        );
    };

    return (
        <div className="flex gap-2">
            {/* Edit button - always first if present */}
            {editItemCb && (
                <SolidButton
                    href={
                        (!useDrawerToUpdate && itemUrl) ? `${itemUrl}${item.seqId ?? item._id}` : undefined
                    }
                    onClick={editItemCb}
                    onMouseEnter={!isTouch ? handleItemPrefetch : undefined}
                    onTouchStart={isTouch ? handleItemPrefetch : undefined}
                    popoverText={canEdit ? uiStrings.quickMenu.edit[locale] : uiStrings.quickMenu.view[locale]}
                    className="py-2 px-2 h-[auto] bg-third-dark/80 dark:bg-third-darker hover:bg-third-dark hover:animate-wiggle"
                >
                    {canEdit ? (
                        <MdEdit className="h-4 w-4 " />
                    ) : (
                        <FaEye className="h-4 w-4 " />
                    )}
                </SolidButton>
            )}

            {/* Inline actions (max 2) */}
            {inlineActions.map((action, index) => (
                <div key={`inline-action-${index}`}>
                    {renderActionButton(action)}
                </div>
            ))}

            {/* Dropdown for overflow actions */}
            {dropdownActions.length > 0 && (
                <DropdownButton
                    items={dropdownActions}
                    triggerIcon={<HiDotsVertical className="h-4 w-4" />}
                    popoverText={uiStrings.quickMenu.moreActions[locale]}
                />
            )}
        </div>
    );
}

export { QuickMenuWithIcons };
