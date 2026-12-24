"use client";
import { SolidButton } from "../buttons/GeneralButtons";
import { useMemo, useState } from "react";
import { HiOutlineSwitchHorizontal } from "@react-icons/all-files/hi/HiOutlineSwitchHorizontal";
import { IoIosSettings } from "@react-icons/all-files/io/IoIosSettings";
import { LoadingCont } from "../loaders/LoadingCont";

interface SwitcherItem {
    _id?: string;
    label?: string;
    url?: string;
}

interface ValuesSwitcherProps {
    itemsLabel?: string;
    noItemsLabel?: React.ReactNode;
    noItemshref?: string;
    items?: SwitcherItem[];
    configItems?: SwitcherItem[];
    activeItem?: SwitcherItem | null;
    cb?: unknown; // accepted for API compatibility; not used
}

function ValuesSwitcher({
    itemsLabel = "",
    noItemsLabel,
    noItemshref,
    items = [],
    configItems = [],
    activeItem,
    cb,
}: ValuesSwitcherProps) {
    const [isLoading, setIsLoading] = useState(false);
    const [showSwitchItems, setShowSwitchItems] = useState(false);
    const [showConfigItems, setShowConfigItems] = useState(false);
    const [activeMenuItems, setActiveMenuItems] = useState<SwitcherItem[]>([]);

    const label = useMemo(() => {
        const found = items.find((i) => i?._id === activeItem?._id);
        return found?.label ?? itemsLabel;
    }, [items, activeItem, itemsLabel]);

    if (!items.length && noItemshref) {
        return <SolidButton href={noItemshref}>{noItemsLabel}</SolidButton>;
    }

    return (
        <div className="w-auto">
            <div className="w-full relative">
                {activeItem && itemsLabel && (
                    <div className="absolute bottom-[calc(100%+2px)] left-0 w-full uppercase py-2 px-3 text-xs bg-primary pointer-events-none">
                        {itemsLabel}
                    </div>
                )}
                <div
                    className={`flex flex-row items-center bg-primary px-3 py-3 ${
                        isLoading ? "justify-center" : "justify-between"
                    }`}
                >
                    <LoadingCont isLoading={isLoading} size="md">
                        <div>{label}</div>
                        <div className="flex gap-1">
                            <SolidButton
                                className={`bg-primary p-2 w-auto h-auto group ${
                                    showConfigItems && "bg-gray-700"
                                }`}
                                onClick={() => {
                                    setShowSwitchItems(false);
                                    setActiveMenuItems(configItems);
                                    setShowConfigItems(!showConfigItems);
                                }}
                            >
                                <IoIosSettings
                                    size={16}
                                    className="group-hover:animate-spin"
                                />
                            </SolidButton>
                            {(items?.length > 1 ||
                                (!activeItem && items?.length > 0)) && (
                                <SolidButton
                                    className={`bg-primary p-2 w-auto h-auto group ${
                                        showSwitchItems && "bg-gray-700"
                                    }`}
                                    onClick={() => {
                                        setShowConfigItems(false);
                                        setActiveMenuItems(items);
                                        setShowSwitchItems(!showSwitchItems);
                                    }}
                                >
                                    <HiOutlineSwitchHorizontal
                                        size={16}
                                        className="group-hover:animate-wiggle"
                                    />
                                </SolidButton>
                            )}
                        </div>
                    </LoadingCont>
                </div>
                {!isLoading && (
                    <div
                        className={`absolute ml-1 w-auto min-w-[200px] bottom-full md:bottom-0 md:left-full left-0  rounded-md flex flex-col-reverse gap-1 ${
                            showSwitchItems || showConfigItems
                                ? "block"
                                : "hidden"
                        }`}
                    >
                        {activeMenuItems.map((item, index) => {
                            if (item?._id !== activeItem?._id) {
                                return (
                                    <div
                                        onClick={() => {
                                            setShowConfigItems(false);
                                            setShowSwitchItems(false);
                                        }}
                                        style={{
                                            animationDelay: `${index * 0.1}s`,
                                        }}
                                        className="opacity-0 animate-pop"
                                    >
                                        <SolidButton
                                            href={item?.url}
                                            key={`switcher_item_${index}`}
                                            className={` bg-gray-700 hover:bg-third p-4 last:mb-0 justify-start whitespace-nowrap`}
                                        >
                                            {item?.label}
                                        </SolidButton>
                                    </div>
                                );
                            }
                            return null;
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}

export { ValuesSwitcher };
