"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { TrueFalseWithIcons } from "../others/TrueFalseWithIcons";
import { QuickMenuWithIcons } from "../others/QuickMenuWithIcons";
import { Badge } from "../badges/Badge";
import { SortToggle } from "./SortToggle";
import { LoadingCont } from "../loaders/LoadingCont";
import { SectionBorder } from "../borders/SectionBorder";

type TableValue = {
    key: string;
    value: string;
    label?: string;
    className?: string;
    type?: string;
};

interface TableProps {
    data: any;
    valuesToUse: TableValue[];
    indexValueName?: string;
    itemUrl?: string;
    quickMenuData?: string[];
    itemName?: string;
    cb?: (item: any, index: number) => void;
    deleteItemCb?: (item: any) => void;
    moveItemCb?: (item: any, direction?: "up" | "down") => void | Promise<void>;
    arrayListActiveItem?: any;
    customActions?: Array<{
        label: string;
        title?: string;
        icon?: React.ReactNode;
        onClick?: (item: any, index: number) => Promise<void>;
        hookType?: string;
        targetCategory?: string;
        sourceConfig?: string;
        sourceField?: string;
    }>;
    sourceConfig?: string;
    sourceField?: string;
    category?: string;
    isRelated: boolean;
    config?: any;
    existingValues?: any;
    activeTenantId?: string;
    relatedDataByCategory?: Record<string, any[]>;
    // Optional sorting support
    sortableFields?: string[]; // Field names that can be sorted
    currentSortField?: string;
    isLoading?: boolean;
    useDrawerToUpdate?: boolean;
    currentSortOrder?: "asc" | "desc";
    onSortChange?: (field: string, order: "asc" | "desc") => void;
}

const TableHover = ({
    data,
    valuesToUse,
    indexValueName,
    itemUrl,
    itemName,
    quickMenuData = [],
    deleteItemCb,
    moveItemCb,
    cb,
    arrayListActiveItem,
    customActions = [],
    sourceConfig,
    sourceField,
    category,
    isRelated = false,
    config,
    existingValues,
    activeTenantId,
    relatedDataByCategory = {},
    sortableFields = [],
    useDrawerToUpdate = false,
    currentSortField = "",
    currentSortOrder = "asc",
    isLoading = false,
    onSortChange,
}: TableProps) => {
    const router = useRouter();
    const [headKeys, setHeadKeys] = useState(valuesToUse);
    const [activeItemIndex, setActiveItemIndex] = useState(
        null as number | null,
    );
    const [lastclickedItem, setLastClickedItem] = useState({});

    useEffect(() => {
        // Only call if we have a valid active item (prevents undefined after data updates)
        if (cb && activeItemIndex !== null && data[activeItemIndex]) {
            cb(data[activeItemIndex], activeItemIndex);
        }
    }, [data]);

    function handleRowClick(item: any, index: number) {
        setActiveItemIndex(index);
        setLastClickedItem;
        // Removed router.push - navigation now handled by Link in QuickMenu
        cb && cb(item, index);
    }

    const gridColumns = useMemo(() => {
        if (!headKeys) return "";
        const colCount = headKeys.length;
        switch (colCount) {
            case 1:
                return "sm:grid-cols-2";
            case 2:
                return "sm:grid-cols-4";
            case 3:
                return "sm:grid-cols-6";
            case 4:
                return "sm:grid-cols-8";
            case 5:
                return "sm:grid-cols-10";
            case 6:
                return "sm:grid-cols-12";
            default:
                return ""; // fallback or maximum value
        }
    }, [headKeys]);

    useEffect(() => {
        if (!arrayListActiveItem) {
            setActiveItemIndex(null);
        }
    }, [arrayListActiveItem]);

    useEffect(() => {
        if (indexValueName) {
            setHeadKeys([
                {
                    key: indexValueName,
                    value: indexValueName,
                    type: "indexValueName",
                },
                ...valuesToUse,
            ]);
        }
    }, [indexValueName, valuesToUse]);

    function getNestedValue(obj: any, path: string) {
        if (!path || path.indexOf(".") === -1) return obj[path];
        return path.split(".").reduce((acc, key) => acc?.[key], obj);
    }

    return (
        <>
            {data?.length > 0 ? (
                <div className="w-full border border-gray-700 rounded-lg bg-primary ">
                    <div
                        className={`hidden sm:grid ${gridColumns} py-2 border-b border-gray-700`}
                    >
                        {headKeys.map((value, index) => {
                            const val = value as any;
                            const fieldValue =
                                typeof val === "object" ? val.value : val;
                            const isSortable =
                                sortableFields.includes(fieldValue);
                            const label =
                                typeof val === "object" && val
                                    ? val?.label || val?.key
                                    : val;

                            return (
                                <div
                                    className={`col-span-2  text-secondary uppercase font-bold text-xs text-center tracking-wider border-r border-gray-700 last:border-0 ${
                                        typeof val === "object" && val
                                            ? val?.className
                                            : ""
                                    }`}
                                    key={`table_head_${index}`}
                                >
                                    {isSortable && onSortChange ? (
                                        <div className="flex items-center justify-center uppercase">
                                            <SortToggle
                                                field={fieldValue}
                                                currentSortField={
                                                    currentSortField
                                                }
                                                currentSortOrder={
                                                    currentSortOrder
                                                }
                                                onSortChange={onSortChange}
                                                label={label}
                                            />
                                        </div>
                                    ) : (
                                        label
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    <div className="flex flex-col  ">
                        {data?.length > 0 &&
                            data.map((item: any, index: number) => {
                                return (
                                    <div
                                        key={`table_items_${index}`}
                                        /*style={{
                                            animationDelay: `${index * 0.1}s`,
                                        }}*/
                                        className={`rounded p-3 sm:p-0  sm:grid ${gridColumns} color-black   border-b last:border-b-0 border-gray-700`}
                                        onClick={() => {
                                            //handleRowClick(item, index);
                                        }}
                                    >
                                        {headKeys.map((value, i) => {
                                            const val = value as any;
                                            return (
                                                <div
                                                    key={`table_items_inner_${index}_${i}`}
                                                    className={`col-span-2 flex items-center justify-between sm:justify-center px-4 py-2 sm:my-1 uppercase  text-secondary
                                                        sm:border-r  sm:last:border-r-0
                                                         border-gray-700  overflow-ellipsis text-xs text-right sm:text-center ${
                                                             val?.className ||
                                                             ""
                                                         }`}
                                                >
                                                    <div className="flex sm:hidden items-center  opacity-70">
                                                        {val?.label
                                                            ? val?.label
                                                            : val?.key}
                                                    </div>
                                                    {(!val?.type ||
                                                        val?.type ==
                                                            "text") && (
                                                        <span className="tracking-wide ">
                                                            {getNestedValue(
                                                                item,
                                                                val.value,
                                                            )}
                                                        </span>
                                                    )}
                                                    {val?.type == "badge" && (
                                                        <div className="w-full flex justify-center">
                                                            <Badge
                                                                size="xs"
                                                                color="gray"
                                                            >
                                                                {getNestedValue(
                                                                    item,
                                                                    val.value,
                                                                )}
                                                            </Badge>
                                                        </div>
                                                    )}
                                                    {val?.type ==
                                                    "indexValueName"
                                                        ? `${
                                                              val?.value || ""
                                                          } ${index + 1}`
                                                        : item[val]}
                                                    {val.type == "date" && (
                                                        <div>
                                                            {new Date(
                                                                getNestedValue(
                                                                    item,
                                                                    val.value,
                                                                ),
                                                            ).toLocaleDateString()}
                                                        </div>
                                                    )}
                                                    {val?.type ==
                                                        "isActive" && (
                                                        <TrueFalseWithIcons
                                                            value={
                                                                item[val?.value]
                                                            }
                                                        ></TrueFalseWithIcons>
                                                    )}

                                                    {val?.type ==
                                                        "quickMenu" && (
                                                        <QuickMenuWithIcons
                                                            item={{
                                                                ...item,
                                                                index,
                                                                itemName,
                                                            }}
                                                            editItemCb={() => {
                                                                handleRowClick(
                                                                    item,
                                                                    index,
                                                                );
                                                            }}
                                                            deleteItemCb={
                                                                deleteItemCb ||
                                                                null
                                                            }
                                                            moveItemCb={
                                                                moveItemCb ||
                                                                null
                                                            }
                                                            itemIndex={index}
                                                            itemsLength={
                                                                data.length
                                                            }
                                                            customActions={
                                                                customActions
                                                            }
                                                            sourceConfig={
                                                                sourceConfig
                                                            }
                                                            sourceField={
                                                                sourceField
                                                            }
                                                            category={category}
                                                            config={config}
                                                            activeTenantId={
                                                                activeTenantId
                                                            }
                                                            existingValues={
                                                                existingValues
                                                            }
                                                            relatedDataByCategory={
                                                                relatedDataByCategory
                                                            }
                                                            display={null}
                                                            useDrawerToUpdate={
                                                                useDrawerToUpdate
                                                            }
                                                            itemUrl={itemUrl}
                                                        ></QuickMenuWithIcons>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                );
                            })}
                    </div>
                </div>
            ) : isLoading ? (
                <div className="w-full text-center p-4">
                    <LoadingCont isLoading={isLoading} size="xl"></LoadingCont>
                </div>
            ) : (
                <div className="w-full text-center">
                    There's no Item to show here
                </div>
            )}
        </>
    );
};

export { TableHover };
