import { useContext, useEffect, useState } from "react";
import { LoadingCont, SectionBorder, SolidButton } from "@moix197/base-ui";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { FaThList } from "@react-icons/all-files/fa/FaThList";
import { FaTable } from "@react-icons/all-files/fa/FaTable";
import { postCall, mergeObjects } from "@moix197/base-ui";
import { TableHover } from "@moix197/base-ui";
import { StackedList } from "@moix197/base-ui";
import { setLocalStorage, getLocalStorage } from "@moix197/helpers";
import FormDrawer from "@moix197/forms/src/components/FormDrawer";
import FormModal from "@moix197/forms/src/components/FormModal";
import { DashboardDataContext } from "../../providers/DashboardDataContextProvider";
import { useNotificationActions } from "@moix197/notifications";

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
    updateCb: any;
    itemUrl?: string;
    activeTenantId: string;
    useDrawerToUpdate?: boolean;
    sourceConfig?: string;
    isParentLoading?: boolean;
    displayMode?: "table" | "list";
    allowDisplayModeToggle?: boolean;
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
}: ArrayListProps) {
    const { showNotification } = useNotificationActions();
    const [componentValues, setComponentValues] = useState(existingValues);
    const [drawerValues, setDrawerValues] = useState({} as Record<string, any>);
    const [isLoading, setIsLoading] = useState(false);
    //TODO REMOVE DASHBOARD DATA CONTEXT FROM HERE
    const { config } = useContext(DashboardDataContext);

    // Display mode state with localStorage persistence
    const displayModeKey = `displayMode_${parentCategory}_${category}_${sectionTitle.replace(" ", "_")}`;
    const [activeDisplayMode, setActiveDisplayMode] = useState<"table" | "list">(() => {
        const stored = getLocalStorage<"table" | "list">(displayModeKey);
        return stored || configDisplayMode || "table";
    });

    function toggleDisplayMode() {
        const next = activeDisplayMode === "table" ? "list" : "table";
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
            [parentName]: [...componentValues[parentName], newItem],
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
                (_, index) => index !== item.index,
            );
            await updateCb(updatedItem, category, updatedItem._id);
        }
    }

    async function moveItem(item, direction: "up" | "down") {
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
        await updateCb(updatedItem, category, updatedItem._id);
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

    const formAndButton = (
        <div className="w-full flex justify-between items-center gap-2">
            {allowDisplayModeToggle && (
                <SolidButton
                    size="sm"
                    className="!bg-transparent text-secondary hover:!bg-gray-700/50 p-2"
                    onClick={toggleDisplayMode}
                    aria-label={`Switch to ${activeDisplayMode === "table" ? "list" : "table"} view`}
                >
                    {activeDisplayMode === "table" ? (
                        <FaThList className="w-4 h-4" />
                    ) : (
                        <FaTable className="w-4 h-4" />
                    )}
                </SolidButton>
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
                        className="self-end !bg-secondary text-secondary"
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
                            <span className="mr-2">Add New</span>{" "}
                            <FaPlus className="w-4 h-4"></FaPlus>
                        </span>
                    </SolidButton>
                ))}
        </div>
    );

    return (
        <div className="w-full">
            <SectionBorder
                title={sectionTitle}
                collapsible={true}
                headerContent={formAndButton}
                pageKey={`${parentCategory}_${category}_${sectionTitle.replace(
                    " ",
                    "_",
                )}`}
            >
                {activeDisplayMode === "list" ? (
                    <StackedList
                        data={
                            componentValues[arrayListItem.name]
                                ? componentValues[arrayListItem.name]
                                : componentValues
                        }
                        deleteItemCb={deleteItem}
                        isRelated={isRelated}
                        moveItemCb={moveItem}
                        itemUrl={itemUrl}
                        arrayListActiveItem={
                            drawerValues[arrayListItem.name]?.activeItemValues
                        }
                        indexValueName={arrayListItem?.itemsTable?.indexValueName}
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
                ) : (
                    <TableHover
                        data={
                            componentValues[arrayListItem.name]
                                ? componentValues[arrayListItem.name]
                                : componentValues
                        }
                        deleteItemCb={deleteItem}
                        isRelated={isRelated}
                        moveItemCb={moveItem}
                        itemUrl={itemUrl}
                        arrayListActiveItem={
                            drawerValues[arrayListItem.name]?.activeItemValues
                        }
                        indexValueName={arrayListItem?.itemsTable?.indexValueName}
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
                        item={
                            drawerValues[arrayListItem.name]?.activeItemValues
                        }
                        resetValues={() => setDrawerValues({})}
                        cb={async (newItem: any) => {
                            //TODO REMOVE THIS LOGIC FROM HERE AND PASS IT TO THE COMPONENT ROOT IF NEEDED
                            //OR AS A CONFIG, WHAEVER ES BETTER

                            const activeIndex =
                                drawerValues[arrayListItem.name]
                                    .activeItemIndex;

                            // Use the passed updateCb with array index context
                            const result = await updateCb(
                                newItem,
                                category,
                                isRelated
                                    ? componentValues[activeIndex]?._id
                                    : componentValues?._id,
                                activeIndex, // Pass the array index as the 4th parameter
                            );

                            return result;
                        }}
                    ></FormDrawer>
                )}
            </SectionBorder>
        </div>
    );
}

export { ArrayList };
