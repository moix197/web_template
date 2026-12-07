import { useContext, useEffect, useMemo, useState } from "react";
import {
    LoadingCont,
    SolidButton,
    DropdownButton,
    HoverTooltip,
} from "@moix197/base-ui";
import type { DropdownAction } from "@moix197/base-ui";
import { PersistentSection } from "../PersistentSection";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { FaThList } from "@react-icons/all-files/fa/FaThList";
import { FaTable } from "@react-icons/all-files/fa/FaTable";
import { FaLayerGroup } from "@react-icons/all-files/fa/FaLayerGroup";
import { FaStream } from "@react-icons/all-files/fa/FaStream";
import { postCall, mergeObjects } from "@moix197/base-ui";
import { TableHover } from "@moix197/base-ui";
import { StackedList } from "@moix197/base-ui";
import { TimelineList } from "@moix197/base-ui";
import { groupItems } from "@moix197/base-ui";
import {
    setLocalStorage,
    getLocalStorage,
    isTerminalStatus,
} from "@moix197/helpers";
import FormDrawer from "@moix197/forms/src/components/FormDrawer";
import FormModal from "@moix197/forms/src/components/FormModal";
import { DashboardDataContext } from "../../providers/DashboardDataContextProvider";
import { useTenantTimezone } from "../../hooks/useTenantTimezone";
import { useNotificationActions } from "@moix197/notifications";
import type { UpdateCbOptions, UpdateCbFn } from "../../types/updateCb";

interface ArrayListProps {
    items?: any[];
    arrayListItem: any;
    existingValues?: any;
    formValues: any[];
    category: string;
    parentCategory: string;
    sectionTitle: string;
    className?: string;
    isRelated?: boolean;
    newItemCb?: (item: any, category: string) => void;
    updateCb: UpdateCbFn;
    itemUrl?: string;
    activeTenantId: string;
    useDrawerToUpdate?: boolean;
    sourceConfig?: string;
    isParentLoading?: boolean;
    displayMode?: "table" | "list" | "timeline";
    allowDisplayModeToggle?: boolean;
    groupBy?: string;
    groupOrder?: string[];
    allowGroupToggle?: boolean;
}

function ArrayList({
    items = [],
    arrayListItem = {},
    existingValues = {},
    formValues = [],
    category = "",
    parentCategory = "",
    sectionTitle,
    updateCb,
    className = "",
    isRelated = false,
    activeTenantId,
    itemUrl,
    newItemCb,
    sourceConfig,
    useDrawerToUpdate = false,
    isParentLoading,
    displayMode: configDisplayMode,
    allowDisplayModeToggle = false,
    groupBy,
    groupOrder,
    allowGroupToggle = false,
}: ArrayListProps) {
    const { showNotification } = useNotificationActions();
    const tenantTz = useTenantTimezone();
    const [componentValues, setComponentValues] = useState(existingValues);
    const [drawerValues, setDrawerValues] = useState({} as Record<string, any>);
    const [isLoading, setIsLoading] = useState(false);
    //TODO REMOVE DASHBOARD DATA CONTEXT FROM HERE
    const { config } = useContext(DashboardDataContext);

    // Display mode state with localStorage persistence
    const displayModeKey = `displayMode_${parentCategory}_${category}_${sectionTitle.replace(" ", "_")}`;
    const [activeDisplayMode, setActiveDisplayMode] = useState<
        "table" | "list" | "timeline"
    >(() => {
        const stored = getLocalStorage<"table" | "list" | "timeline">(displayModeKey);
        return stored || configDisplayMode || "table";
    });

    // Group field state with localStorage persistence
    const groupFieldKey = `groupField_${parentCategory}_${category}_${sectionTitle.replace(" ", "_")}`;
    const [activeGroupField, setActiveGroupField] = useState<string | null>(
        () => {
            if (allowGroupToggle) {
                const stored = getLocalStorage<string | null>(groupFieldKey);
                if (stored !== undefined && stored !== null)
                    return stored || null;
            }
            return groupBy || null;
        },
    );

    function selectGroupField(field: string | null) {
        setActiveGroupField(field);
        setLocalStorage(groupFieldKey, field ?? "");
    }

    // Build groupable field options from valuesToUse
    const groupableFields = useMemo(() => {
        const values = arrayListItem?.itemsTable?.values ?? [];
        return values
            .filter(
                (v: any) =>
                    v.type !== "quickMenu" && v.type !== "indexValueName",
            )
            .map((v: any) => ({
                label: v.label || v.key || v.value,
                value: v.value,
            }));
    }, [arrayListItem?.itemsTable?.values]);

    // Compute grouped data when activeGroupField is set
    const dataSource = componentValues[arrayListItem.name]
        ? componentValues[arrayListItem.name]
        : componentValues;

    const groupedData = useMemo(() => {
        if (!activeGroupField) return null;
        const items = Array.isArray(dataSource) ? dataSource : [];
        // Only apply groupOrder when grouping by the config's default groupBy field
        const order = activeGroupField === groupBy ? groupOrder : undefined;
        const groups = groupItems(items, activeGroupField, order);
        let offset = 0;
        return groups.map((group) => {
            const result = { ...group, startIndex: offset };
            offset += group.items.length;
            return result;
        });
    }, [dataSource, activeGroupField, groupBy, groupOrder]);

    const DISPLAY_MODES = ["list", "table", "timeline"] as const;
    function toggleDisplayMode() {
        const currentIndex = DISPLAY_MODES.indexOf(activeDisplayMode);
        const next = DISPLAY_MODES[(currentIndex + 1) % DISPLAY_MODES.length];
        setActiveDisplayMode(next);
        setLocalStorage(displayModeKey, next);
    }

    useEffect(() => {
        setComponentValues(existingValues);
    }, [existingValues]);

    async function addNewItem(parentName: string, newItem: any) {
        setIsLoading(true);

        const newValue = {
            ...componentValues,
            [parentName]: [...(componentValues[parentName] || []), newItem],
        };

        const postItem = {
            data: newValue,
            category,
            id: newValue._id,
            activeTenant: { _id: activeTenantId },
        };

        const result = await postCall("/api/update", postItem);

        showNotification(result);
        setIsLoading(false);

        /*if (!result?.err) {
			setComponentValues(newValue);
		}*/
    }

    async function deleteItem(item: any) {
        if (isRelated) {
            // Related items live in their own collection — call the delete endpoint
            setIsLoading(true);
            const result = await postCall("/api/delete", {
                category,
                id: item._id,
                activeTenant: { _id: activeTenantId },
            });
            showNotification(result);
            setIsLoading(false);
        } else {
            // Embedded array items — filter from parent and update
            const updatedItem = { ...componentValues };
            updatedItem[item.itemName] = updatedItem[item.itemName].filter(
                (_: unknown, index: number) => index !== item.index,
            );
            await updateCb({
                data: updatedItem,
                category,
                itemId: updatedItem._id,
            });
        }
    }

    async function moveItem(item: any, direction: "up" | "down") {
        const updatedItem = { ...componentValues };
        const arr = [...updatedItem[item.itemName]]; // clone array to avoid mutation
        const index = item.index;

        // Determine new index
        const newIndex = direction === "up" ? index - 1 : index + 1;

        // Ensure new index is within bounds
        if (newIndex < 0 || newIndex >= arr.length) return; // can't move

        // Swap the items
        const temp = arr[index];
        arr[index] = arr[newIndex];
        arr[newIndex] = temp;

        // Assign updated array
        updatedItem[item.itemName] = arr;

        // Update DB
        await updateCb({
            data: updatedItem,
            category,
            itemId: updatedItem._id,
        });
    }

    function setActiveItemCb(item: any, index: number) {
        // Don't update if item is undefined (prevents stale callbacks from overwriting valid data)
        if (!item) return;

        let tempItem = { ...drawerValues } as Record<string, any>;
        tempItem[arrayListItem.name] = tempItem[arrayListItem.name] ?? {}; // Ensure that arrayListItem.name exists

        tempItem[arrayListItem.name].activeItemValues = item; // Set activeItemValues
        tempItem[arrayListItem.name].activeItemIndex = index; // Set activeItemIndex
        setDrawerValues(tempItem);
    }

    const groupDropdownItems: DropdownAction[] = useMemo(() => {
        const noneOption: DropdownAction = {
            label: `None${!activeGroupField ? " ✓" : ""}`,
            onClick: () => selectGroupField(null),
        };
        const fieldOptions: DropdownAction[] = groupableFields.map(
            (f: { label: string; value: string }) => ({
                label: `${f.label}${activeGroupField === f.value ? " ✓" : ""}`,
                onClick: () => selectGroupField(f.value),
            }),
        );
        return [noneOption, ...fieldOptions];
    }, [groupableFields, activeGroupField]);

    const formAndButton = (
        <div className="w-full flex justify-between items-center gap-2">
            {(allowDisplayModeToggle || allowGroupToggle) && (
                <div className="flex items-center gap-1">
                    {allowGroupToggle && (
                        <HoverTooltip text="Group by">
                            <div>
                                <DropdownButton
                                    items={groupDropdownItems}
                                    triggerIcon={
                                        <FaLayerGroup className="w-5 h-5" />
                                    }
                                    triggerLabel={
                                        activeGroupField
                                            ? groupableFields.find(
                                                  (f: { value: string }) =>
                                                      f.value ===
                                                      activeGroupField,
                                              )?.label
                                            : undefined
                                    }
                                    className="!bg-transparent !text-secondary hover:!bg-gray-700/50"
                                />
                            </div>
                        </HoverTooltip>
                    )}
                    {allowDisplayModeToggle && (
                        <SolidButton
                            className="!bg-transparent !text-secondary hover:!bg-gray-700/50 p-2"
                            onClick={toggleDisplayMode}
                            popoverText={`Layout: ${activeDisplayMode === "table" ? "Table" : activeDisplayMode === "list" ? "List" : "Timeline"}`}
                        >
                            {activeDisplayMode === "table" ? (
                                <FaThList className="w-5 h-5" />
                            ) : activeDisplayMode === "list" ? (
                                <FaStream className="w-5 h-5" />
                            ) : (
                                <FaTable className="w-5 h-5" />
                            )}
                        </SolidButton>
                    )}
                </div>
            )}
            {config[category]?.perm[category].create &&
                arrayListItem?.allowAddNew !== false &&
                (!arrayListItem?.newItem ? (
                    <FormModal
                        itemValues={formValues}
                        category={category}
                        sectionTitle={sectionTitle}
                        itemName={
                            arrayListItem?.sectionTitleSingular
                                ? arrayListItem.sectionTitleSingular
                                : config[category]?.data?.singularName
                        }
                        config={config}
                        activeTenantId={activeTenantId}
                        cb={async (newItem: any) => {
                            newItemCb
                                ? await newItemCb(newItem, category)
                                : await addNewItem(arrayListItem.name, newItem);
                        }}
                    ></FormModal>
                ) : (
                    <SolidButton
                        size="sm"
                        className="self-end !bg-secondary text-secondary !h-7 px-2 py-0.5 text-[11px]"
                        isLoading={isLoading}
                        onClick={async () => {
                            newItemCb
                                ? await newItemCb(
                                      arrayListItem.newItem,
                                      category,
                                  )
                                : await addNewItem(
                                      arrayListItem.name,
                                      arrayListItem.newItem,
                                  );
                        }}
                    >
                        <span className="flex justify-center items-center">
                            <span className="mr-1">Add New</span>{" "}
                            <FaPlus className="w-3 h-3"></FaPlus>
                        </span>
                    </SolidButton>
                ))}
        </div>
    );

    return (
        <div className="w-full">
            <PersistentSection
                title={sectionTitle}
                collapsible={true}
                headerContent={formAndButton}
                sectionId={`${parentCategory}_${category}_${sectionTitle.replace(
                    / /g,
                    "_",
                )}`}
            >
                {groupedData ? (
                    <div className="flex flex-col gap-1">
                        {groupedData
                            .filter((g) => !g.isEmpty)
                            .map((group) => (
                                <PersistentSection
                                    key={group.groupKey}
                                    title={group.groupKey}
                                    collapsible={true}
                                    defaultExpanded={
                                        !isTerminalStatus(group.groupKey)
                                    }
                                    sectionId={`${parentCategory}_${category}_${sectionTitle.replace(/ /g, "_")}_${group.groupKey}`}
                                    badge={{ count: group.items.length }}
                                    className="!mb-0 !border-gray-800 !bg-transparent"
                                >
                                    {activeDisplayMode === "list" ? (
                                        <StackedList
                                            data={group.items}
                                            deleteItemCb={deleteItem}
                                            isRelated={isRelated}
                                            moveItemCb={moveItem}
                                            itemUrl={itemUrl}
                                            arrayListActiveItem={
                                                drawerValues[arrayListItem.name]
                                                    ?.activeItemValues
                                            }
                                            indexValueName={
                                                arrayListItem?.itemsTable
                                                    ?.indexValueName
                                            }
                                            quickMenuData={
                                                arrayListItem?.itemsTable
                                                    ?.quickMenu
                                            }
                                            valuesToUse={
                                                arrayListItem?.itemsTable
                                                    ?.values
                                            }
                                            itemName={arrayListItem?.name}
                                            cb={setActiveItemCb}
                                            customActions={
                                                arrayListItem?.customActions ||
                                                []
                                            }
                                            sourceConfig={
                                                sourceConfig || category
                                            }
                                            sourceField={arrayListItem?.name}
                                            category={category}
                                            config={config}
                                            existingValues={existingValues}
                                            activeTenantId={activeTenantId}
                                            useDrawerToUpdate={
                                                useDrawerToUpdate
                                            }
                                            initialLimit={
                                                arrayListItem?.itemsTable
                                                    ?.initialLimit
                                            }
                                            indexOffset={group.startIndex}
                                            tenantTz={tenantTz}
                                        />
                                    ) : activeDisplayMode === "timeline" ? (
                                        <TimelineList
                                            data={group.items}
                                            deleteItemCb={deleteItem}
                                            isRelated={isRelated}
                                            moveItemCb={moveItem}
                                            itemUrl={itemUrl}
                                            arrayListActiveItem={
                                                drawerValues[arrayListItem.name]
                                                    ?.activeItemValues
                                            }
                                            indexValueName={
                                                arrayListItem?.itemsTable
                                                    ?.indexValueName
                                            }
                                            quickMenuData={
                                                arrayListItem?.itemsTable
                                                    ?.quickMenu
                                            }
                                            valuesToUse={
                                                arrayListItem?.itemsTable
                                                    ?.values
                                            }
                                            itemName={arrayListItem?.name}
                                            cb={setActiveItemCb}
                                            customActions={
                                                arrayListItem?.customActions ||
                                                []
                                            }
                                            sourceConfig={
                                                sourceConfig || category
                                            }
                                            sourceField={arrayListItem?.name}
                                            category={category}
                                            config={config}
                                            existingValues={existingValues}
                                            activeTenantId={activeTenantId}
                                            useDrawerToUpdate={
                                                useDrawerToUpdate
                                            }
                                            initialLimit={
                                                arrayListItem?.itemsTable
                                                    ?.initialLimit
                                            }
                                            indexOffset={group.startIndex}
                                            highlight={
                                                arrayListItem?.itemsTable
                                                    ?.highlight
                                            }
                                            tenantTz={tenantTz}
                                        />
                                    ) : (
                                        <TableHover
                                            data={group.items}
                                            deleteItemCb={deleteItem}
                                            isRelated={isRelated}
                                            moveItemCb={moveItem}
                                            itemUrl={itemUrl}
                                            arrayListActiveItem={
                                                drawerValues[arrayListItem.name]
                                                    ?.activeItemValues
                                            }
                                            indexValueName={
                                                arrayListItem?.itemsTable
                                                    ?.indexValueName
                                            }
                                            quickMenuData={
                                                arrayListItem?.itemsTable
                                                    ?.quickMenu
                                            }
                                            valuesToUse={
                                                arrayListItem?.itemsTable
                                                    ?.values
                                            }
                                            itemName={arrayListItem?.name}
                                            cb={setActiveItemCb}
                                            customActions={
                                                arrayListItem?.customActions ||
                                                []
                                            }
                                            sourceConfig={
                                                sourceConfig || category
                                            }
                                            sourceField={arrayListItem?.name}
                                            category={category}
                                            config={config}
                                            existingValues={existingValues}
                                            activeTenantId={activeTenantId}
                                            useDrawerToUpdate={
                                                useDrawerToUpdate
                                            }
                                            initialLimit={
                                                arrayListItem?.itemsTable
                                                    ?.initialLimit
                                            }
                                            indexOffset={group.startIndex}
                                        />
                                    )}
                                </PersistentSection>
                            ))}
                    </div>
                ) : activeDisplayMode === "list" ? (
                    <StackedList
                        data={dataSource}
                        deleteItemCb={deleteItem}
                        isRelated={isRelated}
                        moveItemCb={moveItem}
                        itemUrl={itemUrl}
                        arrayListActiveItem={
                            drawerValues[arrayListItem.name]?.activeItemValues
                        }
                        indexValueName={
                            arrayListItem?.itemsTable?.indexValueName
                        }
                        quickMenuData={arrayListItem?.itemsTable?.quickMenu}
                        valuesToUse={arrayListItem?.itemsTable?.values}
                        itemName={arrayListItem?.name}
                        cb={setActiveItemCb}
                        customActions={arrayListItem?.customActions || []}
                        sourceConfig={sourceConfig || category}
                        sourceField={arrayListItem?.name}
                        category={category}
                        config={config}
                        existingValues={existingValues}
                        activeTenantId={activeTenantId}
                        useDrawerToUpdate={useDrawerToUpdate}
                        initialLimit={arrayListItem?.itemsTable?.initialLimit}
                        tenantTz={tenantTz}
                    />
                ) : activeDisplayMode === "timeline" ? (
                    <TimelineList
                        data={dataSource}
                        deleteItemCb={deleteItem}
                        isRelated={isRelated}
                        moveItemCb={moveItem}
                        itemUrl={itemUrl}
                        arrayListActiveItem={
                            drawerValues[arrayListItem.name]?.activeItemValues
                        }
                        indexValueName={
                            arrayListItem?.itemsTable?.indexValueName
                        }
                        quickMenuData={arrayListItem?.itemsTable?.quickMenu}
                        valuesToUse={arrayListItem?.itemsTable?.values}
                        itemName={arrayListItem?.name}
                        cb={setActiveItemCb}
                        customActions={arrayListItem?.customActions || []}
                        sourceConfig={sourceConfig || category}
                        sourceField={arrayListItem?.name}
                        category={category}
                        config={config}
                        existingValues={existingValues}
                        activeTenantId={activeTenantId}
                        useDrawerToUpdate={useDrawerToUpdate}
                        initialLimit={arrayListItem?.itemsTable?.initialLimit}
                        highlight={
                            arrayListItem?.itemsTable?.highlight
                        }
                        tenantTz={tenantTz}
                    />
                ) : (
                    <TableHover
                        data={dataSource}
                        deleteItemCb={deleteItem}
                        isRelated={isRelated}
                        moveItemCb={moveItem}
                        itemUrl={itemUrl}
                        arrayListActiveItem={
                            drawerValues[arrayListItem.name]?.activeItemValues
                        }
                        indexValueName={
                            arrayListItem?.itemsTable?.indexValueName
                        }
                        quickMenuData={arrayListItem?.itemsTable?.quickMenu}
                        valuesToUse={arrayListItem?.itemsTable?.values}
                        itemName={arrayListItem?.name}
                        cb={setActiveItemCb}
                        customActions={arrayListItem?.customActions || []}
                        sourceConfig={sourceConfig || category}
                        sourceField={arrayListItem?.name}
                        category={category}
                        config={config}
                        existingValues={existingValues}
                        activeTenantId={activeTenantId}
                        useDrawerToUpdate={useDrawerToUpdate}
                        initialLimit={arrayListItem?.itemsTable?.initialLimit}
                    />
                )}

                {useDrawerToUpdate && (
                    <FormDrawer
                        updateValues={arrayListItem}
                        category={category}
                        activeTenantId={activeTenantId}
                        item={
                            drawerValues[arrayListItem.name]?.activeItemValues
                        }
                        resetValues={() => setDrawerValues({})}
                        cb={async (options: UpdateCbOptions) => {
                            const activeIndex =
                                drawerValues[arrayListItem.name]
                                    .activeItemIndex;

                            return await updateCb({
                                ...options,
                                category,
                                itemId: isRelated
                                    ? componentValues[activeIndex]?._id
                                    : componentValues?._id,
                                activeIndex,
                            });
                        }}
                    ></FormDrawer>
                )}
            </PersistentSection>
        </div>
    );
}

export { ArrayList };
