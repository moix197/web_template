import { useContext, useEffect, useState } from "react";
import { SolidButton } from "@moix197/base-ui";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { postCall, mergeObjects } from "@moix197/base-ui";
import { TableHover } from "@moix197/base-ui";
import FormDrawer from "@moix197/forms/src/components/FormDrawer";
import FormModal from "@moix197/forms/src/components/FormModal";
import { DashboardDataContext } from "../../providers/DashboardDataContextProvider";
import { useNotifications } from "@moix197/notifications";

interface ArrayListProps {
    items?: any[];
    arrayListItem: any;
    existingValues: any;
    formValues: any[];
    category: string;
    className?: string;
    isRelated?: boolean;
    newItemCb?: (item: any, category: string) => void;
    updateCb: any;
    activeTenantId: "string";
    useDrawerToUpdate?: boolean;
}

function ArrayList({
    items = [],
    arrayListItem = {},
    existingValues = {},
    formValues = [],
    category = "",
    updateCb,
    className = "",
    isRelated = false,
    activeTenantId,
    newItemCb,
    useDrawerToUpdate = false,
}: ArrayListProps) {
    const { showNotification } = useNotifications();
    const [componentValues, setComponentValues] = useState(existingValues);
    const [drawerValues, setDrawerValues] = useState({} as Record<string, any>);
    const [isLoading, setIsLoading] = useState(false);
    //TODO REMOVE DASHBOARD DATA CONTEXT FROM HERE
    const { config } = useContext(DashboardDataContext);

    useEffect(() => {
        setComponentValues(existingValues);
    }, [existingValues]);

    async function addNewItem(parentName: string, newItem: any) {
        setIsLoading(true);

        console.log("componentValues", componentValues);
        console.log("parentName", parentName);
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

    async function deleteItem(item) {
        const updatedItem = { ...componentValues };

        updatedItem[item.itemName] = updatedItem[item.itemName].filter(
            (_, index) => index !== item.index
        );

        await updateCb(updatedItem, category, updatedItem._id);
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
        let tempItem = { ...drawerValues } as Record<string, any>;
        tempItem[arrayListItem.name] = tempItem[arrayListItem.name] ?? {}; // Ensure that arrayListItem.name exists

        tempItem[arrayListItem.name].activeItemValues = item; // Set activeItemValues
        tempItem[arrayListItem.name].activeItemIndex = index; // Set activeItemIndex
        setDrawerValues(tempItem);
    }

    return (
        <div className="w-full">
            <div className="w-full flex justify-between items-center mb-4">
                {!arrayListItem?.newItem ? (
                    <FormModal
                        itemValues={formValues}
                        category={category}
                        itemName={
                            arrayListItem?.sectionTitleSingular
                                ? arrayListItem.sectionTitleSingular
                                : config[category]?.data?.singularName
                        }
                        cb={async (newItem: any) => {
                            newItemCb
                                ? await newItemCb(newItem, category)
                                : await addNewItem(arrayListItem.name, newItem);
                        }}
                    ></FormModal>
                ) : (
                    <SolidButton
                        className="self-end"
                        isLoading={isLoading}
                        onClick={async () => {
                            newItemCb
                                ? await newItemCb(
                                      arrayListItem.newItem,
                                      category
                                  )
                                : await addNewItem(
                                      arrayListItem.name,
                                      arrayListItem.newItem
                                  );
                        }}
                    >
                        <span className="flex justify-center items-center">
                            <span className="mr-2">Add New</span>{" "}
                            <FaPlus className="w-4 h-4"></FaPlus>
                        </span>
                    </SolidButton>
                )}
            </div>
            <TableHover
                data={
                    componentValues[arrayListItem.name]
                        ? componentValues[arrayListItem.name]
                        : componentValues
                }
                deleteItemCb={deleteItem}
                moveItemCb={moveItem}
                arrayListActiveItem={
                    drawerValues[arrayListItem.name]?.activeItemValues
                }
                indexValueName={arrayListItem?.itemsTable?.indexValueName}
                quickMenuData={arrayListItem?.itemsTable?.quickMenu}
                valuesToUse={arrayListItem?.itemsTable?.values}
                itemName={arrayListItem?.name}
                cb={setActiveItemCb}
            ></TableHover>
            {useDrawerToUpdate && (
                <FormDrawer
                    updateValues={arrayListItem}
                    category={category}
                    item={drawerValues[arrayListItem.name]?.activeItemValues}
                    resetValues={() => setDrawerValues({})}
                    cb={async (newItem: any) => {
                        //TODO REMOVE THIS LOGIC FROM HERE AND PASS IT TO THE COMPONENT ROOT IF NEEDED
                        //OR AS A CONFIG, WHAEVER ES BETTER
                        const tempAry = componentValues[arrayListItem.name]
                            ? componentValues[arrayListItem.name]
                            : componentValues;

                        tempAry[
                            drawerValues[arrayListItem.name].activeItemIndex
                        ] = mergeObjects(
                            tempAry[
                                drawerValues[arrayListItem.name].activeItemIndex
                            ],
                            newItem
                        );
                        let tempObj = {} as Record<string, any>;
                        tempObj[arrayListItem.name] = tempAry;

                        const postItem = {
                            data: isRelated ? newItem : tempObj,
                            category,
                            id: drawerValues[category]?.activeItemValues?._id
                                ? drawerValues[category]?.activeItemValues?._id
                                : componentValues._id,
                            activeTenant: { _id: activeTenantId },
                        };

                        const result = await postCall("/api/update", postItem);
                        showNotification(result);
                        return result;
                    }}
                ></FormDrawer>
            )}
        </div>
    );
}

export { ArrayList };
