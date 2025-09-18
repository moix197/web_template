"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { TrueFalseWithIcons } from "../others/TrueFalseWithIcons";
import { QuickMenuWithIcons } from "../others/QuickMenuWithIcons";

interface TableProps {
    data: any;
    valuesToUse: string[];
    indexValueName?: string;
    itemUrl?: string;
    quickMenuData?: string[];
    itemName?: string;
    cb?: (item: any, index: number) => void;
    deleteItemCb?: (item: string) => void;
    moveItemCb?: (item: string) => void;
    arrayListActiveItem?: any;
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
}: TableProps) => {
    const router = useRouter();
    const [headKeys, setHeadKeys] = useState(valuesToUse);
    const [activeItemIndex, setActiveItemIndex] = useState(
        null as number | null
    );
    const [lastclickedItem, setLastClickedItem] = useState({});

    useEffect(() => {
        cb && cb(data[activeItemIndex], activeItemIndex);
    }, [data]);

    function handleRowClick(item: any, index: number) {
        setActiveItemIndex(index);
        setLastClickedItem;
        itemUrl && router.push(`${itemUrl}${item._id}`);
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
            setHeadKeys([indexValueName, ...valuesToUse]);
        }
    }, [indexValueName, valuesToUse]);

    function getNestedValue(obj: any, path: string) {
        if (!path || path.indexOf(".") === -1) return obj[path];
        return path.split(".").reduce((acc, key) => acc?.[key], obj);
    }

    return (
        <>
            {data?.length > 0 ? (
                <div className="w-full">
                    <div
                        className={`hidden sm:grid ${gridColumns} py-2 border-b border-gray-600`}
                    >
                        {headKeys.map((value, index) => {
                            return (
                                <div
                                    className={`col-span-2 bg-gray-900 text-secondary uppercase font-bold text text-center tracking-wider border-r border-gray-500 last:border-0 ${
                                        index % 2 == 0 && "bg-[#181e29d9]"
                                    } ${value?.className}`}
                                    key={`table_head_${index}`}
                                >
                                    {value?.label ? value?.label : value?.key}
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
                                        style={{
                                            animationDelay: `${index * 0.1}s`,
                                        }}
                                        className={`opacity-0 animate-slide_up p-3 sm:p-0  sm:grid ${gridColumns}   ${
                                            activeItemIndex == index &&
                                            "bg-blue-500"
                                        } border-b border-gray-900 color-black dark:border-gray-600 bg-gray-900 cursor-pointer group`}
                                        onClick={() =>
                                            handleRowClick(item, index)
                                        }
                                    >
                                        {headKeys.map((value, i) => {
                                            return (
                                                <div
                                                    key={`table_items_inner_${index}_${i}`}
                                                    className={`col-span-2 flex items-center justify-between px-4 py-2 sm:my-1 uppercase whitespace-nowrap text-secondary text-sm ${
                                                        i % 2 == 0 &&
                                                        "bg-[#181e29d9]"
                                                    } group-hover:bg-gray-600 ${
                                                        value?.className
                                                    }`}
                                                >
                                                    <div className="flex sm:hidden items-center text-xs opacity-70">
                                                        {value?.label
                                                            ? value?.label
                                                            : value?.key}
                                                    </div>
                                                    {(!value?.type ||
                                                        value?.type ==
                                                            "text") && (
                                                        <span className="tracking-wide text-sm">
                                                            {getNestedValue(
                                                                item,
                                                                value.value
                                                            )}
                                                        </span>
                                                    )}
                                                    {value?.type ==
                                                    "indexValueName"
                                                        ? `${
                                                              value?.value || ""
                                                          } ${index + 1}`
                                                        : item[value]}
                                                    {value.type == "date" && (
                                                        <div>
                                                            {new Date(
                                                                getNestedValue(
                                                                    item,
                                                                    value.value
                                                                )
                                                            ).toLocaleDateString()}
                                                        </div>
                                                    )}
                                                    {value?.type ==
                                                        "isActive" && (
                                                        <TrueFalseWithIcons
                                                            value={
                                                                item[
                                                                    value?.value
                                                                ]
                                                            }
                                                        ></TrueFalseWithIcons>
                                                    )}
                                                    {value?.type ==
                                                        "quickMenu" && (
                                                        <QuickMenuWithIcons
                                                            item={{
                                                                ...item,
                                                                index,
                                                                itemName,
                                                            }}
                                                            deleteItemCb={
                                                                deleteItemCb ||
                                                                null
                                                            }
                                                            moveItemCb={
                                                                moveItemCb ||
                                                                null
                                                            }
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
            ) : (
                <div className="w-full text-center">
                    There's no Item to show here
                </div>
            )}
        </>
    );
};

export { TableHover };
