"use client";
import { useParams } from "next/navigation";
import { useContext, useMemo, useState, useCallback, useEffect } from "react";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { useDashboardData } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import { ListSkeleton, TitleXl, DataFilter } from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import { TableHover } from "@moix197/base-ui";
import { useTenantData } from "@moix197/workspaces";

const CategoryPage = () => {
    const { category } = useParams() as {
        category: string;
    };
    const { config, isLoading, getAllItems } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();

    const categoryConfig = useMemo(
        () => config?.[category],
        [config, category]
    );

    // Filter state management
    const [filters, setFilters] = useState<Record<string, any>>({});
    const [data, setData] = useState<any[] | null>(null);

    // Generate filter fields from table configuration (before any conditional returns)
    const filterFields = useMemo(() => {
        if (!categoryConfig?.itemsTable?.values) return [];

        return categoryConfig.itemsTable.values
            .filter(
                (field: any) =>
                    field.type !== "isActive" && field.type !== "quickMenu"
            )
            .map((field: any) => ({
                name: field.value,
                label: field.key || field.label || field.value,
                type: "text",
                validation: "text",
                placeholder: `Filter by ${field.key || field.value}...`,
            }));
    }, [categoryConfig]);

    // Extract categories needed for disable conditions (similar to MainWithTabs pattern)
    const categoriesToLoad = useMemo(() => {
        if (!categoryConfig?.itemsTable?.customActions) return [];

        const categories = new Set<string>();
        categoryConfig.itemsTable.customActions.forEach((action: any) => {
            if (action.disableCondition?.category) {
                categories.add(action.disableCondition.category);
            }
        });

        return Array.from(categories);
    }, [categoryConfig]);

    console.log("categoryConfig", categoryConfig);

    // Pre-allocate 3 stable slots for disable condition categories
    // This allows us to use hooks without violating Rules of Hooks
    // (dynamic .map() breaks React, but fixed slots work)
    const cat0 = categoriesToLoad[0] || null;
    const cat1 = categoriesToLoad[1] || null;
    const cat2 = categoriesToLoad[2] || null;

    const [data0, setData0] = useState<any[] | null>(null);
    const [data1, setData1] = useState<any[] | null>(null);
    const [data2, setData2] = useState<any[] | null>(null);

    // Always call 3 hooks (stable - no Rules of Hooks violation)
    // useDashboardData handles empty string gracefully, provides real-time updates
    useDashboardData(cat0 || "", setData0, false, null, {});
    useDashboardData(cat1 || "", setData1, false, null, {});
    useDashboardData(cat2 || "", setData2, false, null, {});

    // Combine into object format for shouldDisableAction helper
    const relatedDataByCategory = useMemo(() => {
        const result: Record<string, any[]> = {};
        if (cat0) result[cat0] = data0 || [];
        if (cat1) result[cat1] = data1 || [];
        if (cat2) result[cat2] = data2 || [];
        return result;
    }, [cat0, cat1, cat2, data0, data1, data2]);

    // Track when we're expecting filtered data vs realtime updates
    const [expectingFilteredData, setExpectingFilteredData] = useState(false);

    // Create a filter-aware setData wrapper to prevent realtime overwrites
    const handleSetData = useCallback(
        (newData: any) => {
            const hasActiveFilters =
                Object.keys(filters).length > 0 &&
                Object.values(filters).some(
                    (value) => value && value.toString().trim() !== ""
                );

            // Always accept data when we're expecting filtered results
            if (expectingFilteredData) {
                setData(newData);
                setExpectingFilteredData(false);
                return;
            }

            // Only accept realtime updates when no filters are active
            if (!hasActiveFilters) {
                setData(newData);
            }
        },
        [filters, expectingFilteredData]
    );

    // All useCallback hooks must be before conditional returns
    const handleFiltersChange = useCallback(
        (newFilters: Record<string, any>) => {
            const hasNewActiveFilters =
                Object.keys(newFilters).length > 0 &&
                Object.values(newFilters).some(
                    (value) => value && value.toString().trim() !== ""
                );

            // Set flag to expect filtered data when filters are applied
            if (hasNewActiveFilters) {
                setExpectingFilteredData(true);
            }

            setFilters(newFilters);
        },
        []
    );

    const handleClearFilters = useCallback(() => {
        setFilters({});
    }, []);

    // Use filters in dashboard data hook
    useDashboardData(
        categoryConfig ? category : "",
        handleSetData,
        false,
        null,
        filters // Always pass filters object, let hook handle empty filters
    );

    if (!config || !categoryConfig) return <div>There&apos;s nothing here</div>;

    const Icon = config[category]?.data?.icon;

    return (
        <>
            <div>
                <div className="flex justify-between items-center mb-8">
                    <div className="flex items-center uppercase gap-2">
                        <div className="animate-pop">
                            {Icon && <Icon size={25} />}
                        </div>
                        <TitleXl>{config[category]?.data?.pluralName}</TitleXl>
                    </div>
                    {category != "usersData" &&
                        config[category]?.forms?.new?.length > 0 &&
                        config[category]?.permissions?.create && (
                            <div className="text-center flex justify-end">
                                <SolidButton
                                    className="!w-full md:!w-auto self-end"
                                    href={`/dashboard/${
                                        activeTenant?.slug &&
                                        activeTenant?.slug + "/"
                                    }${category}/new`}
                                >
                                    <span className="flex justify-center items-center">
                                        <span className="mr-2">
                                            Create new{" "}
                                            {
                                                config[category]?.data
                                                    ?.singularName
                                            }
                                        </span>{" "}
                                        <FaPlus className="w-4 h-4"></FaPlus>
                                    </span>
                                </SolidButton>
                            </div>
                        )}
                </div>

                {/* Filter Component */}
                {filterFields.length > 0 && (
                    <DataFilter
                        fields={filterFields}
                        onFiltersChange={handleFiltersChange}
                        onClearFilters={handleClearFilters}
                    />
                )}
                {!isLoading ? (
                    <TableHover
                        data={data}
                        valuesToUse={config[category]?.itemsTable?.values}
                        category={category}
                        config={config}
                        customActions={
                            config[category]?.itemsTable?.customActions
                        }
                        itemUrl={`/dashboard${
                            activeTenant?.slug && "/" + activeTenant?.slug
                        }/${category}/`}
                        activeTenantId={activeTenant?._id}
                        relatedDataByCategory={relatedDataByCategory}
                    ></TableHover>
                ) : (
                    <ListSkeleton></ListSkeleton>
                )}
            </div>
        </>
    );
};

export default CategoryPage;
