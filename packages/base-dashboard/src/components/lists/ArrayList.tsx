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
    readProperty,
    readPropertyStrict,
} from "@moix197/helpers";
import type {
    DataRecord,
    EmptyItemsTableColumn,
    ItemsTableColumn,
    ItemsTableColumnDef,
    ResolvedConfigTexts,
} from "@moix197/helpers";
import type { CreateFormValues, FormUpdateValues } from "@moix197/forms/src/types";
import FormDrawer from "@moix197/forms/src/components/FormDrawer";
import FormModal from "@moix197/forms/src/components/FormModal";
import { DashboardDataContext } from "../../providers/DashboardDataContextProvider";
import { useTenantTimezone } from "../../hooks/useTenantTimezone";
import { useNotificationActions } from "@moix197/notifications";
import type { UpdateCbOptions, UpdateCbFn } from "../../types/updateCb";
import type { DashboardItem } from "../../types/dashboard.types";
import type {
    ArrayListRowAction,
    ArrayListSection,
    ArrayListTable,
    DashboardConfigMap,
} from "../../types/sections.types";
import { filterList, spreadIterable } from "../../utils/listOps";

/**
 * What the list renders from: the parent record holding the section's
 * embedded array (`record[section.name]`), or the related rows themselves.
 */
export type ArrayListValues = DashboardItem | readonly DashboardItem[];

/**
 * Fields of the create form. A `forms.create: []` config (legacy quirk) makes
 * `forms.create.values` the array's `values` method; it is forwarded as is.
 */
export type ArrayListFormValues = CreateFormValues;

/** Per-section drawer state: the row being edited and its index. */
type DrawerSlot = { activeItemValues?: DashboardItem; activeItemIndex?: number };

/**
 * `config[category]?.perm[category].create`, read exactly as before: it
 * throws when the category config has no `perm` (the hidden-category
 * placeholder) or no entry for `category`.
 */
function readCreatePermission(
    config: DashboardConfigMap,
    category: string,
): boolean | undefined {
    const categoryConfig = config[category];
    if (categoryConfig === undefined || categoryConfig === null) return undefined;
    const perm = categoryConfig.perm;
    if (perm === undefined || perm === null) {
        throw new TypeError(`Cannot read properties of ${perm} (reading '${category}')`);
    }
    const flags = perm[category];
    if (flags === undefined || flags === null) {
        throw new TypeError(`Cannot read properties of ${flags} (reading 'create')`);
    }
    return flags.create;
}

/** `value` holds rows: a related list, or the parent record's embedded array. */
function isRowList(value: unknown): value is readonly DashboardItem[] {
    return Array.isArray(value);
}

const NO_ROWS: readonly DashboardItem[] = [];

/**
 * The ungrouped table's `data`: `record[section.name]` when truthy, else the
 * list values. A non-array value (the parent record, or the `{}` default,
 * when the section's array field is missing) has no `length`, so the tables
 * showed it as empty, but with `initialLimit` set their `data.slice` threw.
 * Both are kept: `[]`, or that TypeError.
 */
function readTableRows(
    value: unknown,
    initialLimit: number | undefined,
): readonly DashboardItem[] {
    if (isRowList(value)) return value;
    if (initialLimit) throw new TypeError("data.slice is not a function");
    return NO_ROWS;
}

/** The section title; a missing one throws as `sectionTitle.replace(...)` did. */
function requireSectionTitle(title: string | undefined): string {
    if (title === undefined) {
        throw new TypeError("Cannot read properties of undefined (reading 'replace')");
    }
    return title;
}

/** The column's definition; a bare-string column has none (its fields read as `undefined`, as an empty column's do). */
function columnDef(
    column: ResolvedConfigTexts<ItemsTableColumn>,
): ResolvedConfigTexts<ItemsTableColumnDef> | EmptyItemsTableColumn | undefined {
    return typeof column === "string" ? undefined : column;
}

interface ArrayListProps {
    items?: readonly DashboardItem[];
    arrayListItem: Partial<ArrayListSection>;
    /** `null` when `GeneralTab` got none (forms drawers before a row is picked). */
    existingValues?: ArrayListValues | null;
    formValues: ArrayListFormValues;
    category: string;
    parentCategory: string;
    /** Required in practice: a missing title throws (as `.replace` did). */
    sectionTitle: string | undefined;
    className?: string;
    isRelated?: boolean;
    /** Gets the created item (forms hand it over as `unknown`) or the section's `newItem`. */
    newItemCb?: (item: unknown, category: string) => void | Promise<void>;
    updateCb: UpdateCbFn;
    itemUrl?: string;
    activeTenantId: string;
    useDrawerToUpdate?: boolean;
    sourceConfig?: string;
    isParentLoading?: boolean;
    displayMode?: "table" | "list" | "timeline";
    allowDisplayModeToggle?: boolean;
    groupBy?: string;
    groupOrder?: ArrayListTable["groupOrder"];
    allowGroupToggle?: boolean;
}

function ArrayList({
    items = [],
    arrayListItem = {},
    existingValues = {},
    formValues = [],
    category = "",
    parentCategory = "",
    sectionTitle: sectionTitleProp,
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
    const [drawerValues, setDrawerValues] = useState(
        {} as Record<string, DrawerSlot>,
    );
    const [isLoading, setIsLoading] = useState(false);
    //TODO REMOVE DASHBOARD DATA CONTEXT FROM HERE
    const { config: contextConfig } = useContext(DashboardDataContext);
    const config: DashboardConfigMap = contextConfig;

    // Section key in the parent record / drawer state (`undefined` -> "undefined", as before).
    const sectionKey = String(arrayListItem.name);
    // Forwarded to the base-ui tables / forms as they are.
    const tableColumns = arrayListItem?.itemsTable?.values;
    const foreignConfig = config;
    const foreignRecord = existingValues;
    const createFormValues = formValues;
    const drawerSection = arrayListItem;

    const sectionTitle = requireSectionTitle(sectionTitleProp);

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
    const [activeGroupField, setActiveGroupField] = useState<
        string | null | undefined
    >(
        () => {
            if (allowGroupToggle) {
                const stored = getLocalStorage<string | null>(groupFieldKey);
                if (stored !== undefined && stored !== null)
                    return stored || null;
            }
            return groupBy || null;
        },
    );

    function selectGroupField(field: string | null | undefined) {
        setActiveGroupField(field);
        setLocalStorage(groupFieldKey, field ?? "");
    }

    // Build groupable field options from valuesToUse
    const groupableFields = useMemo(() => {
        const values = arrayListItem?.itemsTable?.values ?? [];
        return values
            .filter(
                (v) =>
                    columnDef(v)?.type !== "quickMenu" &&
                    columnDef(v)?.type !== "indexValueName",
            )
            .map((v) => ({
                label:
                    columnDef(v)?.label ||
                    columnDef(v)?.key ||
                    columnDef(v)?.value,
                value: columnDef(v)?.value,
            }));
    }, [arrayListItem?.itemsTable?.values]);

    // Compute grouped data when activeGroupField is set
    const dataSource = readPropertyStrict(componentValues, sectionKey)
        ? readPropertyStrict(componentValues, sectionKey)
        : componentValues;

    const groupedData = useMemo(() => {
        if (!activeGroupField) return null;
        const items = isRowList(dataSource) ? dataSource : [];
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

    async function addNewItem(parentName: string, newItem: unknown) {
        setIsLoading(true);

        const newValue = {
            ...componentValues,
            [parentName]: [
                ...spreadIterable(
                    readPropertyStrict(componentValues, parentName) || [],
                ),
                newItem,
            ],
        };

        const postItem = {
            data: newValue,
            category,
            id: readProperty(newValue, "_id"),
            activeTenant: { _id: activeTenantId },
        };

        const result = await postCall("/api/update", postItem);

        showNotification(result);
        setIsLoading(false);

        /*if (!result?.err) {
			setComponentValues(newValue);
		}*/
    }

    async function deleteItem(item: ArrayListRowAction) {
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
            const updatedItem: DataRecord = { ...componentValues };
            updatedItem[String(item.itemName)] = filterList(
                updatedItem[String(item.itemName)],
                (_: unknown, index: number) => index !== item.index,
            );
            await updateCb({
                data: updatedItem,
                category,
                itemId: updatedItem._id,
            });
        }
    }

    async function moveItem(item: ArrayListRowAction, direction: "up" | "down") {
        const updatedItem: DataRecord = { ...componentValues };
        const arr = spreadIterable(updatedItem[String(item.itemName)]); // clone array to avoid mutation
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
        updatedItem[String(item.itemName)] = arr;

        // Update DB
        await updateCb({
            data: updatedItem,
            category,
            itemId: updatedItem._id,
        });
    }

    function setActiveItemCb(item: DashboardItem, index: number) {
        // Don't update if item is undefined (prevents stale callbacks from overwriting valid data)
        if (!item) return;

        let tempItem: Record<string, DrawerSlot> = { ...drawerValues };
        tempItem[sectionKey] = tempItem[sectionKey] ?? {}; // Ensure that arrayListItem.name exists

        tempItem[sectionKey].activeItemValues = item; // Set activeItemValues
        tempItem[sectionKey].activeItemIndex = index; // Set activeItemIndex
        setDrawerValues(tempItem);
    }

    const groupDropdownItems: DropdownAction[] = useMemo(() => {
        const noneOption: DropdownAction = {
            label: `None${!activeGroupField ? " ✓" : ""}`,
            onClick: () => selectGroupField(null),
        };
        const fieldOptions: DropdownAction[] = groupableFields.map(
            (f) => ({
                label: `${f.label}${activeGroupField === f.value ? " ✓" : ""}`,
                onClick: () => selectGroupField(f.value),
            }),
        );
        return [noneOption, ...fieldOptions];
    }, [groupableFields, activeGroupField]);

    const groupTriggerLabel = activeGroupField
        ? groupableFields.find((f) => f.value === activeGroupField)?.label
        : undefined;

    // FormModal hands the created record over as `unknown` (forms' `cb` type).
    const addCreatedItem = async (newItem: unknown) => {
        newItemCb
            ? await newItemCb(newItem, category)
            : await addNewItem(sectionKey, newItem);
    };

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
                                    triggerLabel={groupTriggerLabel}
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
            {readCreatePermission(config, category) &&
                arrayListItem?.allowAddNew !== false &&
                (!arrayListItem?.newItem ? (
                    <FormModal
                        itemValues={createFormValues}
                        category={category}
                        sectionTitle={sectionTitle}
                        itemName={
                            arrayListItem?.sectionTitleSingular
                                ? arrayListItem.sectionTitleSingular
                                : config[category]?.data?.singularName
                        }
                        config={foreignConfig}
                        activeTenantId={activeTenantId}
                        cb={addCreatedItem}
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
                                      sectionKey,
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
                                                drawerValues[sectionKey]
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
                                            valuesToUse={tableColumns}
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
                                            config={foreignConfig}
                                            existingValues={foreignRecord}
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
                                                drawerValues[sectionKey]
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
                                            valuesToUse={tableColumns}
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
                                            config={foreignConfig}
                                            existingValues={foreignRecord}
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
                                                drawerValues[sectionKey]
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
                                            valuesToUse={tableColumns}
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
                                            config={foreignConfig}
                                            existingValues={foreignRecord}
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
                        data={readTableRows(
                            dataSource,
                            arrayListItem?.itemsTable?.initialLimit,
                        )}
                        deleteItemCb={deleteItem}
                        isRelated={isRelated}
                        moveItemCb={moveItem}
                        itemUrl={itemUrl}
                        arrayListActiveItem={
                            drawerValues[sectionKey]?.activeItemValues
                        }
                        indexValueName={
                            arrayListItem?.itemsTable?.indexValueName
                        }
                        quickMenuData={arrayListItem?.itemsTable?.quickMenu}
                        valuesToUse={tableColumns}
                        itemName={arrayListItem?.name}
                        cb={setActiveItemCb}
                        customActions={arrayListItem?.customActions || []}
                        sourceConfig={sourceConfig || category}
                        sourceField={arrayListItem?.name}
                        category={category}
                        config={foreignConfig}
                        existingValues={foreignRecord}
                        activeTenantId={activeTenantId}
                        useDrawerToUpdate={useDrawerToUpdate}
                        initialLimit={arrayListItem?.itemsTable?.initialLimit}
                        tenantTz={tenantTz}
                    />
                ) : activeDisplayMode === "timeline" ? (
                    <TimelineList
                        data={readTableRows(
                            dataSource,
                            arrayListItem?.itemsTable?.initialLimit,
                        )}
                        deleteItemCb={deleteItem}
                        isRelated={isRelated}
                        moveItemCb={moveItem}
                        itemUrl={itemUrl}
                        arrayListActiveItem={
                            drawerValues[sectionKey]?.activeItemValues
                        }
                        indexValueName={
                            arrayListItem?.itemsTable?.indexValueName
                        }
                        quickMenuData={arrayListItem?.itemsTable?.quickMenu}
                        valuesToUse={tableColumns}
                        itemName={arrayListItem?.name}
                        cb={setActiveItemCb}
                        customActions={arrayListItem?.customActions || []}
                        sourceConfig={sourceConfig || category}
                        sourceField={arrayListItem?.name}
                        category={category}
                        config={foreignConfig}
                        existingValues={foreignRecord}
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
                        data={readTableRows(
                            dataSource,
                            arrayListItem?.itemsTable?.initialLimit,
                        )}
                        deleteItemCb={deleteItem}
                        isRelated={isRelated}
                        moveItemCb={moveItem}
                        itemUrl={itemUrl}
                        arrayListActiveItem={
                            drawerValues[sectionKey]?.activeItemValues
                        }
                        indexValueName={
                            arrayListItem?.itemsTable?.indexValueName
                        }
                        quickMenuData={arrayListItem?.itemsTable?.quickMenu}
                        valuesToUse={tableColumns}
                        itemName={arrayListItem?.name}
                        cb={setActiveItemCb}
                        customActions={arrayListItem?.customActions || []}
                        sourceConfig={sourceConfig || category}
                        sourceField={arrayListItem?.name}
                        category={category}
                        config={foreignConfig}
                        existingValues={foreignRecord}
                        activeTenantId={activeTenantId}
                        useDrawerToUpdate={useDrawerToUpdate}
                        initialLimit={arrayListItem?.itemsTable?.initialLimit}
                    />
                )}

                {useDrawerToUpdate && (
                    <FormDrawer
                        updateValues={drawerSection}
                        category={category}
                        activeTenantId={activeTenantId}
                        item={
                            drawerValues[sectionKey]?.activeItemValues
                        }
                        resetValues={() => setDrawerValues({})}
                        cb={async (options: UpdateCbOptions) => {
                            const activeIndex =
                                drawerValues[sectionKey].activeItemIndex;

                            return await updateCb({
                                ...options,
                                category,
                                itemId: isRelated
                                    ? readProperty(
                                          readPropertyStrict(
                                              componentValues,
                                              String(activeIndex),
                                          ),
                                          "_id",
                                      )
                                    : readProperty(componentValues, "_id"),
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
