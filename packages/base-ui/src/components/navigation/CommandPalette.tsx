"use client";

import { useContext, useMemo, useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { GenericModal } from "../modals/GenericModal";
import { CloseButton } from "../buttons/CloseButton";
import { useRelatedItems } from "../../hooks/useRelatedItems";
import type { DataRecord } from "@moix197/helpers";
import type { PaletteDashboardContext, RelatedItem } from "../../types/navigation";
import { pickText } from "../../utils/pickText";
import { FaLink } from "@react-icons/all-files/fa/FaLink";
import { FaArrowDown } from "@react-icons/all-files/fa/FaArrowDown";
import { FaArrowRight } from "@react-icons/all-files/fa/FaArrowRight";
import { uiStrings, useLocale } from "@moix197/i18n";

interface CommandPaletteProps {
    isOpen: boolean;
    onClose: () => void;
    currentCategory?: string;
    currentItem?: DataRecord | null;
    dashboardContext: PaletteDashboardContext | null | undefined;
}

export function CommandPalette({
    isOpen,
    onClose,
    currentCategory,
    currentItem,
    dashboardContext,
}: CommandPaletteProps) {
    const [searchQuery, setSearchQuery] = useState("");
    const [isMobile, setIsMobile] = useState(false);
    const params = useParams();
    const router = useRouter();
    const slugParam = params?.tenantSlug;
    const tenantSlug =
        (Array.isArray(slugParam) ? slugParam.join(",") : slugParam) || "";
    const { locale } = useLocale();

    // Detect mobile screen size
    useEffect(() => {
        const checkMobile = () => {
            setIsMobile(window.innerWidth < 768);
        };

        checkMobile();
        window.addEventListener("resize", checkMobile);

        return () => window.removeEventListener("resize", checkMobile);
    }, []);

    // Get related items using the hook (now with loading state)
    const { items: relatedItems, isLoading: isLoadingRelated } =
        useRelatedItems(
            currentCategory || "",
            currentItem,
            tenantSlug,
            dashboardContext,
        );

    // Filter related items by search query
    const filteredRelatedItems = useMemo(() => {
        if (!searchQuery.trim()) return relatedItems;

        const query = searchQuery.toLowerCase();
        return relatedItems.filter((item) =>
            item.title.toLowerCase().includes(query),
        );
    }, [relatedItems, searchQuery]);

    // Group items by relationship type
    const { parentItems, siblingItems } = useMemo(() => {
        const parent: RelatedItem[] = [];
        const siblings: RelatedItem[] = [];

        filteredRelatedItems.forEach((item) => {
            if (item.relationshipType === "parent") {
                parent.push(item);
            } else if (item.relationshipType === "sibling") {
                siblings.push(item);
            }
        });

        return { parentItems: parent, siblingItems: siblings };
    }, [filteredRelatedItems]);

    const handleItemClick = (path: string) => {
        onClose();
        router.push(path);
    };

    const currentItemTitle = currentItem
        ? pickText(
              currentItem[
                  dashboardContext?.config?.[currentCategory || ""]?.data
                      ?.titleField || "title"
              ],
              currentItem.name,
          ) ?? "Current Item"
        : "";

    return (
        <GenericModal
            isOpen={isOpen}
            onClose={onClose}
            size={isMobile ? "full" : "2xl"}
            dismissible={true}
        >
            <div className="p-0">
                {/* Header Hint */}
                <div className="border-b border-gray-200 dark:border-gray-700">
                    <div className="px-4 py-3 mb-3  bg-gray-50 dark:bg-gray-900 text-xs text-gray-500 dark:text-gray-400">
                        <div className="flex items-center justify-between">
                            <span>
                                {uiStrings.common.pressEscToClose[locale]}
                            </span>
                        </div>
                    </div>
                </div>
                {/* Results Container */}
                <div className="max-h-[60vh] overflow-y-auto">
                    {isLoadingRelated ? (
                        <div className="p-8 text-center text-gray-500 dark:text-gray-400">
                            <div className="animate-pulse">
                                <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-3/4 mx-auto mb-2"></div>
                                <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-1/2 mx-auto"></div>
                            </div>
                            <p className="text-xs mt-3">
                                {uiStrings.common.loadingRelatedItems[locale]}
                            </p>
                        </div>
                    ) : relatedItems.length > 0 ? (
                        <div className="p-2">
                            {/* Section Header */}
                            <div className="mb-2 px-3 py-2 text-xs uppercase font-semibold text-gray-500 dark:text-gray-400 flex items-center gap-2">
                                <FaLink className="text-gray-400" />
                                {uiStrings.nav.relatedTo[locale]} "{currentItemTitle}"
                            </div>

                            {/* Parent Items */}
                            {parentItems.length > 0 && (
                                <div className="mb-4 pl-2">
                                    <div className="px-3 mb-2 text-xs font-medium text-gray-400 dark:text-gray-500 flex items-center gap-2">
                                        <FaArrowDown className="text-xs" />
                                        {uiStrings.nav.parentOf[locale]} {parentItems[0]?.category}
                                    </div>
                                    <div className="ml-0">
                                        {parentItems.map((item) => (
                                            <ResultItem
                                                key={item.id}
                                                item={item}
                                                onClick={() =>
                                                    handleItemClick(item.path)
                                                }
                                                variant="parent"
                                            />
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Sibling Items */}
                            {siblingItems.length > 0 && (
                                <div className="pl-4">
                                    <div className="px-3 mb-2 text-xs font-medium text-gray-400 dark:text-gray-500 flex items-center gap-2">
                                        <FaArrowRight className="text-xs" />
                                        {uiStrings.nav.siblingOf[locale]} {currentCategory} (
                                        {siblingItems.length})
                                    </div>
                                    <div className="ml-6">
                                        {siblingItems.map((item) => (
                                            <ResultItem
                                                key={item.id}
                                                item={item}
                                                onClick={() =>
                                                    handleItemClick(item.path)
                                                }
                                            />
                                        ))}
                                    </div>

                                    {/* View All Button */}
                                </div>
                            )}
                            <button
                                onClick={() => {
                                    onClose();
                                    router.push(
                                        `/dashboard/${tenantSlug}/${currentCategory}`,
                                    );
                                }}
                                className="cursor-pointer w-full mt-2 px-3 py-2 text-sm text-blue-600 dark:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors text-center font-medium"
                            >
                                {uiStrings.nav.viewAll[locale]}{" "}
                                {dashboardContext?.config?.[currentCategory || ""]
                                    ?.data?.pluralName || currentCategory}
                            </button>
                        </div>
                    ) : filteredRelatedItems.length === 0 && searchQuery ? (
                        <div className="p-8 text-center text-gray-500 dark:text-gray-400">
                            <FaLink className="mx-auto mb-3 text-3xl opacity-30" />
                            <p className="text-sm">
                                {uiStrings.common.noResultsFor[locale]} "{searchQuery}"
                            </p>
                            <p className="text-xs mt-1 opacity-70">
                                {uiStrings.common.tryDifferentSearch[locale]}
                            </p>
                        </div>
                    ) : relatedItems.length === 0 ? (
                        <div className="p-8 text-center text-gray-500 dark:text-gray-400">
                            <FaLink className="mx-auto mb-3 text-3xl opacity-30" />
                            <p className="text-sm">{uiStrings.common.noRelatedItemsFound[locale]}</p>
                            <p className="text-xs mt-1 opacity-70">
                                {uiStrings.common.relatedItemsWillAppear[locale]}
                            </p>
                        </div>
                    ) : null}
                </div>

                {/* Footer with Close Button */}
                <div className="relative pt-4 border-t border-gray-200 dark:border-gray-700">
                    {/* Close Button (top-right, outside input) */}

                    {/* Search Input */}
                    <div className="relative">
                        <input
                            type="text"
                            placeholder={uiStrings.common.searchOrJumpTo[locale]}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full px-4 py-3 pr-12 text-base bg-primary dark:bg-fourth border-1 rounded-lg focus:ring-2 focus:ring-blue-600  border-gray-600 text-secondary placeholder-gray-500"
                            autoFocus
                        />
                        <div className="hidden md:block absolute right-3 top-1/2 transform -translate-y-1/2 text-xs text-gray-400 bg-gray-200 dark:bg-gray-700 px-2 py-1 rounded">
                            ⌘K
                        </div>
                    </div>
                </div>
            </div>
        </GenericModal>
    );
}

// Result Item Component
function ResultItem({
    item,
    onClick,
    variant = "sibling",
}: {
    item: RelatedItem;
    onClick: () => void;
    variant?: "parent" | "sibling";
}) {
    const Icon = item.icon;

    // PARENT CARD STYLE
    if (variant === "parent") {
        return (
            <div
                onClick={onClick}
                className="w-full mb-2 flex items-center gap-3 px-4 py-4
                           rounded-lg shadow-sm bg-white dark:bg-gray-800
                           hover:shadow-md hover:bg-gray-50 dark:hover:bg-gray-700
                           transition-all cursor-pointer group"
            >
                {Icon && (
                    <div
                        className="w-6 h-6 flex items-center justify-center
                                    text-blue-600 dark:text-blue-400"
                    >
                        <Icon size={20} />
                    </div>
                )}
                <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">
                        {item.title}
                    </div>
                    <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        {item.category}
                    </div>
                </div>
                <div className="opacity-0 group-hover:opacity-100 transition-opacity">
                    <FaArrowRight className="text-sm text-blue-600 dark:text-blue-400" />
                </div>
            </div>
        );
    }

    // SIBLING LIST STYLE
    return (
        <div
            onClick={onClick}
            className="w-full mb-1 flex items-center gap-3 px-3 py-2.5
                       rounded-md shadow-sm hover:bg-gray-100 dark:hover:bg-gray-700/50
                       transition-colors cursor-pointer group"
        >
            {Icon && (
                <div
                    className="w-4 h-4 flex items-center justify-center
                                text-gray-400 dark:text-gray-500"
                >
                    <Icon size={14} />
                </div>
            )}
            <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-gray-700 dark:text-gray-300 truncate">
                    {item.title}
                </div>
            </div>
            <div className="opacity-0 group-hover:opacity-100 transition-opacity">
                <FaArrowRight className="text-xs text-gray-400" />
            </div>
        </div>
    );
}
