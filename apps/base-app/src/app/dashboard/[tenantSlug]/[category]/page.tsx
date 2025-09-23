"use client";
import { useParams } from "next/navigation";
import { useContext, useMemo, useState, useCallback } from "react";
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
    const { config, isLoading } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();

    // Track component renders for books category
    if (category === "books") {
        console.log("🏗️ CategoryPage render for books", {
            timestamp: Date.now(),
            isLoading,
            hasConfig: !!config
        });
    }
    const categoryConfig = useMemo(
        () => config?.[category],
        [config, category]
    );

    // Filter state management
    const [filters, setFilters] = useState<Record<string, any>>({});
    const [data, setData] = useState<any[] | null>(null);

    // Track filter state changes for books
    if (category === "books") {
        console.log("🎛️ Current filter state for books:", {
            filters: JSON.stringify(filters),
            dataLength: Array.isArray(data) ? data.length : typeof data
        });
    }

    // Generate filter fields from table configuration (before any conditional returns)
    const filterFields = useMemo(() => {
        if (!categoryConfig?.itemsTable?.values) return [];

        return categoryConfig.itemsTable.values
            .filter((field: any) => field.type !== "isActive" && field.type !== "quickMenu")
            .map((field: any) => ({
                name: field.value,
                label: field.key || field.label || field.value,
                type: "text",
                validation: "text",
                placeholder: `Filter by ${field.key || field.value}...`
            }));
    }, [categoryConfig]);

    // Track when we're expecting filtered data vs realtime updates
    const [expectingFilteredData, setExpectingFilteredData] = useState(false);

    // Create a filter-aware setData wrapper to prevent realtime overwrites
    const handleSetData = useCallback((newData: any) => {
        const hasActiveFilters = Object.keys(filters).length > 0 &&
            Object.values(filters).some(value => value && value.toString().trim() !== '');

        console.log('📝 handleSetData called:', {
            newData: newData?.length || 'non-array',
            hasActiveFilters,
            expectingFilteredData,
            filters
        });

        // Always accept data when we're expecting filtered results
        if (expectingFilteredData) {
            console.log('✅ Setting expected filtered data');
            setData(newData);
            setExpectingFilteredData(false);
            return;
        }

        // Only accept realtime updates when no filters are active
        if (!hasActiveFilters) {
            console.log('✅ Setting realtime data (no filters)');
            setData(newData);
        } else {
            console.log('🚫 Ignoring realtime update while filters are active');
        }
    }, [filters, expectingFilteredData]);

    // All useCallback hooks must be before conditional returns
    const handleFiltersChange = useCallback((newFilters: Record<string, any>) => {
        const hasNewActiveFilters = Object.keys(newFilters).length > 0 &&
            Object.values(newFilters).some(value => value && value.toString().trim() !== '');

        console.log('🔄 Filters changing:', { newFilters, hasNewActiveFilters });

        // Set flag to expect filtered data when filters are applied
        if (hasNewActiveFilters) {
            setExpectingFilteredData(true);
        }

        setFilters(newFilters);
    }, []);

    const handleClearFilters = useCallback(() => {
        setFilters({});
    }, []);

    // Use filters in dashboard data hook
    useDashboardData(
        categoryConfig ? category : null,
        handleSetData,
        false,
        null,
        filters  // Always pass filters object, let hook handle empty filters
    );

    if (!config || !categoryConfig) return <div>There's nothing here</div>;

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
                        config[category]?.forms?.new?.length > 0 && (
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
                        itemUrl={`/dashboard${
                            activeTenant?.slug && "/" + activeTenant?.slug
                        }/${category}/`}
                    ></TableHover>
                ) : (
                    <ListSkeleton></ListSkeleton>
                )}
            </div>
        </>
    );
};

export default CategoryPage;
