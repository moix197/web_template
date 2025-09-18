"use client";
import { useParams } from "next/navigation";
import { useContext, useMemo, useState } from "react";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { useDashboardData } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import { ListSkeleton } from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import { TableHover } from "@moix197/base-ui";
import { useTenantData } from "@moix197/workspaces";

const CategoryPage = () => {
    const { category } = useParams() as {
        category: string;
    };
    const { config, isLoading } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const categoryConfig = useMemo(
        () => config?.[category],
        [config, category]
    );

    // Don’t render anything while deciding / or show a tiny placeholder
    //

    const [data, setData] = useState<{ result: { value: any[] } } | null>(null);
    useDashboardData(categoryConfig ? category : null, setData, false, null);

    if (!config || !categoryConfig) return <div>There's nothing here</div>;

    //if (!config || !categoryConfig) return <div>There's nothing here</div>;

    return (
        <>
            <div>
                <div className="text-center uppercase mb-8">
                    <h1 className="text-2xl">
                        {config[category]?.data?.pluralName}
                    </h1>
                </div>
                {category != "usersData" &&
                    config[category]?.forms?.new?.length > 0 && (
                        <div className="text-center mb-4 flex justify-end">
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
                                        {config[category]?.data?.singularName}
                                    </span>{" "}
                                    <FaPlus className="w-4 h-4"></FaPlus>
                                </span>
                            </SolidButton>
                        </div>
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
