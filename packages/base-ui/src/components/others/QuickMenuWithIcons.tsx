import { SolidButton } from "../buttons/GeneralButtons";
import { useContext, useState } from "react";
import { IoChevronUpOutline } from "@react-icons/all-files/io5/IoChevronUpOutline";
import { IoChevronDownOutline } from "@react-icons/all-files/io5/IoChevronDownOutline";
import { AiOutlineDelete } from "@react-icons/all-files/ai/AiOutlineDelete";
import { FaTasks } from "@react-icons/all-files/fa/FaTasks";
import { MdEdit } from "@react-icons/all-files/md/MdEdit";
import { FaEye } from "@react-icons/all-files/fa/FaEye";
import { FaExternalLinkAlt } from "@react-icons/all-files/fa/FaExternalLinkAlt";
import { useNotificationActions } from "@moix197/notifications";
import {
    shouldDisableAction,
    prefetchDashboardData,
    prefetchRelatedItems,
    isTouchDevice,
    useNavigationPrefetch,
} from "@moix197/helpers";
import { DashboardDataContext } from "@moix197/dashboard";

function QuickMenuWithIcons({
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
    display,
    itemUrl,
}) {
    const [delLoading, setdelLoading] = useState(false);
    const [moveLoading, setMoveLoading] = useState(false);
    const [customLoading, setCustomLoading] = useState({});
    const { showNotification } = useNotificationActions();
    const { getAllItems } = useContext(DashboardDataContext);
    const prefetchRoute = useNavigationPrefetch();

    // Detect if device supports touch (mobile/tablet) for prefetch event
    const isTouch = isTouchDevice();

    // Helper function to transform segment data to task data based on config
    function transformSegmentToTaskData(segmentData, hookConfig) {
        const transformedData = {};

        // Use configurable field mapping if available
        if (hookConfig.valuesToUseForNewItem) {
            hookConfig.valuesToUseForNewItem.forEach((mapping) => {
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
        sources: Record<string, any>[]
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
    function getNestedValue(obj, path) {
        if (!path || !obj) return undefined;
        return path.split(".").reduce((current, key) => current?.[key], obj);
    }

    // Helper to set nested values
    function setNestedValue(obj, path, value) {
        if (!path) return;
        const keys = path.split(".");
        const lastKey = keys.pop();
        const target = keys.reduce((current, key) => {
            if (!(key in current)) current[key] = {};
            return current[key];
        }, obj);
        target[lastKey] = value;
    }

    // Check if user has any editable fields (not disabled/readOnly)
    const canEdit =
        config?.[category]?.forms?.update?.values?.some(
            (field: any) => !field.disabled && !field.readOnly
        ) ?? true; // Default to true if config not available

    // Prefetch handler for edit button (main item + related items + route)
    const handleItemPrefetch = () => {
        if (!category || !item?._id) return;

        // Prefetch main item data
        prefetchDashboardData(getAllItems, {
            category: category,
            itemId: item._id,
        });

        // Prefetch related items that will be shown on detail page
        // This includes items with showAtMain: true or showAtMainTop: true
        prefetchRelatedItems(getAllItems, category, item._id, config);

        // Prefetch the route (RSC payload) for instant navigation
        if (itemUrl) {
            prefetchRoute(`${itemUrl}${item._id}`);
        }
    };

    return (
        <div className="flex gap-2">
            {editItemCb && (
                <SolidButton
                    onClick={editItemCb}
                    onMouseEnter={!isTouch ? handleItemPrefetch : undefined}
                    onTouchStart={isTouch ? handleItemPrefetch : undefined}
                    popoverText={canEdit ? "Edit" : "View"}
                    className="py-2 px-2 h-[auto] bg-third-dark hover:bg-third hover:animate-wiggle"
                >
                    {canEdit ? (
                        <MdEdit className="h-4 w-4 " />
                    ) : (
                        <FaEye className="h-4 w-4 " />
                    )}
                </SolidButton>
            )}
            {itemUrl && (
                <SolidButton
                    onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        window.open(`${itemUrl}${item?._id}`, "_blank");
                    }}
                    popoverText="Open in New Tab"
                    className="py-2 px-2 h-[auto] bg-third-dark hover:bg-third hover:animate-wiggle"
                >
                    <FaExternalLinkAlt className="h-4 w-4" />
                </SolidButton>
            )}
            {deleteItemCb && (
                <SolidButton
                    spinner={{
                        className: `bg-primary`,
                        color: "info",
                    }}
                    popoverText="Delete"
                    checkConfirmation={true}
                    isLoading={delLoading}
                    onClick={async (e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        setdelLoading(true);
                        deleteItemCb && (await deleteItemCb(item));
                        setdelLoading(false);
                    }}
                    confirmationData={{
                        titleText: "Are you sure you want to delete this item?",
                        confirmText: "Yes, I'm sure",
                        closeText: "No, cancel",
                    }}
                    className="py-2 px-2 h-[auto] hover:animate-wiggle"
                >
                    <AiOutlineDelete className="h-4 w-4 " />
                </SolidButton>
            )}
            {display?.moveItem &&
                moveItemCb &&
                itemsLength > 1 &&
                itemIndex > 0 && (
                    <SolidButton
                        className="py-2 px-2 h-[auto] bg-primary hover:bg-gray-700 hover:animate-wiggle"
                        spinner={{
                            className: `!bg-primary `,
                            color: "info",
                        }}
                        isLoading={moveLoading}
                        onClick={async (e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setMoveLoading(true);
                            moveItemCb && (await moveItemCb(item, "up"));
                            setMoveLoading(false);
                        }}
                    >
                        <IoChevronUpOutline className="h-4 w-4"></IoChevronUpOutline>
                    </SolidButton>
                )}
            {display?.moveItem &&
                moveItemCb &&
                itemsLength > 1 &&
                itemsLength - 1 !== itemIndex && (
                    <SolidButton
                        className="py-2 px-2 h-[auto] min-h-2 min-w-2  bg-primary hover:bg-gray-700 group hover:animate-wiggle"
                        spinner={{
                            className: `!bg-primary `,
                            color: "info",
                        }}
                        isLoading={moveLoading}
                        onClick={async (e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setMoveLoading(true);
                            moveItemCb && (await moveItemCb(item, "down"));
                            setMoveLoading(false);
                        }}
                    >
                        <IoChevronDownOutline className="h-4 w-4"></IoChevronDownOutline>
                    </SolidButton>
                )}

            {/* Custom Actions */}
            {customActions?.length > 0 &&
                customActions.map((action, actionIndex) => {
                    // Check if action should be disabled based on config
                    const isDisabled = shouldDisableAction(
                        action,
                        item,
                        relatedDataByCategory,
                        null // userTenant not needed since backend filters handle user matching
                    );

                    // Use disabled state config if button is disabled
                    const displayConfig =
                        isDisabled && action.disabledState
                            ? { ...action, ...action.disabledState }
                            : action;

                    return (
                        <SolidButton
                            key={`custom_action_${actionIndex}`}
                            disabled={isDisabled}
                            popoverText={displayConfig?.popoverText}
                            spinner={{
                                className: `bg-primary`,
                                color: "info",
                            }}
                            confirmationData={{
                                titleText:
                                    displayConfig?.confirmModal?.titleText,
                                confirmText:
                                    displayConfig?.confirmModal?.confirmText,
                                closeText:
                                    displayConfig?.confirmModal?.closeText,
                            }}
                            checkConfirmation={!isDisabled}
                            isLoading={customLoading[actionIndex] || false}
                            onClick={async (e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                setCustomLoading((prev) => ({
                                    ...prev,
                                    [actionIndex]: true,
                                }));

                                try {
                                    if (action.hookType) {
                                        // Get the hook configuration to transform the data
                                        const configName =
                                            action.sourceConfig ||
                                            sourceConfig ||
                                            category;

                                        const hookConfig =
                                            config?.[configName]
                                                ?.customActionHooks?.[
                                                action.hookType
                                            ];

                                        if (!hookConfig) {
                                            throw new Error(
                                                `Hook config '${action.hookType}' not found in '${configName}'`
                                            );
                                        }

                                        // Transform segment data to task data
                                        const transformedTaskData =
                                            transformSegmentToTaskData(
                                                item,
                                                hookConfig
                                            );

                                        // Make API call with transformed data
                                        const response = await fetch(
                                            "/api/create",
                                            {
                                                method: "POST",
                                                headers: {
                                                    "Content-Type":
                                                        "application/json",
                                                },
                                                body: JSON.stringify({
                                                    category:
                                                        action.targetCategory ||
                                                        "tasks",
                                                    data: transformedTaskData,
                                                    activeTenant: {
                                                        _id: activeTenantId,
                                                    },
                                                }),
                                            }
                                        );

                                        const result = await response.json();

                                        // Show success notification
                                        showNotification(result);
                                    } else if (action.onClick) {
                                        // Legacy onClick approach
                                        await action.onClick(item, itemIndex);
                                    }
                                } catch (error) {
                                    console.error(
                                        `Error executing custom action:`,
                                        error
                                    );
                                    showNotification({
                                        err: true,
                                        message: `Error: ${error.message}`,
                                    });
                                }

                                setCustomLoading((prev) => ({
                                    ...prev,
                                    [actionIndex]: false,
                                }));
                            }}
                            className={
                                isDisabled
                                    ? "py-2 px-2 h-[auto] bg-gray-600 cursor-not-allowed"
                                    : "py-2 px-2 h-[auto] bg-green-500 dark:bg-green-700 hover:bg-blue-700 hover:animate-wiggle"
                            }
                            title={displayConfig.title || displayConfig.label}
                        >
                            {action.icon ? (
                                typeof action.icon === "function" ? (
                                    <action.icon className="h-4 w-4" />
                                ) : (
                                    action.icon
                                )
                            ) : (
                                <FaTasks className="h-4 w-4" />
                            )}
                        </SolidButton>
                    );
                })}
        </div>
    );
}

export { QuickMenuWithIcons };
