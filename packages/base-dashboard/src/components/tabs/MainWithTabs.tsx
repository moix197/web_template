import { Tabs, TabItem, TabsProps } from "flowbite-react";
import { CustomTabStyles } from "../../types/flowbite";
import { useEffect, useState, ReactNode } from "react";
import { ArrayList } from "@moix197/dashboard";
import { getCall } from "@moix197/base-ui";
import { RelatedItemWithList } from "../lists/RelatedItemWithList";
import { GeneralTab } from "./GeneralTab";
import { useDashboardData } from "../../hooks/useDashboardData";

//prettier-ignore
const theme = {
	"base": "flex flex-col gap-2",
	"tablist": {
	  "base": "flex text-center",
	  "variant": {
		"default": "flex-wrap border-b border-gray-200 dark:border-gray-700",
		"underline": "-mb-px flex-wrap border-b  border-gray-200 dark:border-gray-700",
		"pills": "flex-wrap space-x-2 text-sm font-medium text-gray-500 dark:text-gray-400",
		"fullWidth": "w-full flex flex-row flex-wrap gap-1 outline-none border-none  rounded-none text-sm font-medium shadow dark:divide-gray-700 dark:text-gray-400",
		"fullWidthSmall": "w-full flex flex-row flex-wrap gap-1 px-0 md:px-20 mt-0 pt-0 outline-none border-none rounded-none text-sm font-medium shadow dark:divide-gray-700 dark:text-gray-400"
	  },
	  "tabitem": {
		"base": "!cursor-pointer !border-r-0 text-md flex-1 flex items-center justify-center rounded-t-lg p-4 font-medium first:ml-0 focus:outline-none disabled:cursor-not-allowed disabled:text-gray-400 disabled:dark:text-gray-500",
		"variant": {
		  "default": {
			"base": "rounded-t-lg ",
			"active": {
			  "on": "bg-gray-100 text-cyan-600 dark:bg-gray-800 dark:text-cyan-500",
			  "off": "text-gray-500 hover:bg-gray-50 hover:text-gray-600 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-300"
			}
		  },
		  "hiddenHeader":{
			"base": "hidden",
			"active": {
							  "on": "hidden",
			  "off": "hidden"
			}
		  },
		  "underline": {
			"base": "rounded-t-lg",
			"active": {
			  "on": "active rounded-t-lg border-b-2 border-cyan-600 text-cyan-600 dark:border-cyan-500 dark:text-cyan-500",
			  "off": "border-b-2 border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-600 dark:text-gray-400 dark:hover:text-gray-300"
			}
		  },
		  "pills": {
			"base": "",
			"active": {
			  "on": "rounded-lg bg-cyan-600 text-secondary",
			  "off": "rounded-lg hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-gray-800 dark:hover:text-secondary"
			}
		  },
		  "fullWidth": {
			"base": "ml-0 py-4 px-3 flex w-full first:ml-0 uppercase ring-0  border-b-2 !border-gray-600",
			"active": {
			  "on": "!ring-0 rounded-none bg-thirdDark text-secondary dark:bg-gray-700 dark:text-secondary",
			  "off": "!ring-0 rounded-none bg-gray-800 hover:bg-gray-700  dark:bg-gray-900 dark:hover:bg-gray-700 dark:hover:text-secondary"
			}
		  },
		  "fullWidthSmall": {
			"base": "h-10 text-xs md:text-md ml-0 flex w-full first:ml-0 uppercase ring-0 border-b-2 !border-gray-600",
			"active": {
			  "on": " !ring-0 rounded-none bg-thirdDark p-4 text-secondary dark:bg-gray-700 dark:text-secondary",
			  "off": "!ring-0 rounded-none bg-gray-800 hover:bg-gray-700  dark:bg-gray-900 dark:hover:bg-gray-700 dark:hover:text-secondary"
			}
		  }
		},
		"icon": "mr-2 h-5 w-5"
	  }
	},
	"tabitemcontainer": {
	  "base": "",
	  "variant": {
		"default": "",
		"underline": "",
		"pills": "",
		"fullWidth": "",
		"fullWidthSmall": "px-0 sm:px-20"
	  }
	},
	"tabpanel": "py-0"
  }

interface MainWithTabsProps extends Omit<TabsProps, "children"> {
    children?: ReactNode;
    variant?: CustomTabStyles;
    className?: string;
    existingValues: any;
    category: string;
    config: any;
    updateCb: any;
    activeTenantId: string;
    relatedItemsAry: any[];
    arrayListItems: any[];
    itemId: string;
}

function MainWithTabs({
    children,
    variant = "default",
    className = "",
    existingValues,
    category,
    config,
    updateCb,
    activeTenantId,
    relatedItemsAry = [],
    arrayListItems = [],
    itemId,
    ...props
}: MainWithTabsProps) {
    // Create hooks for each related item category
    const relatedItemsData = relatedItemsAry.map((relatedItem) => {
        const [data, setData] = useState(null);
        const filter = { [relatedItem.relatedValue]: itemId };

        useDashboardData(relatedItem.name, setData, null, filter);

        return {
            ...relatedItem,
            values: data || [],
        };
    });

    const getAdditionalFormValues = () => {
        // Return only the main category form values
        // Related items with showAtMain: true will have their own separate GeneralTab sections
        return config[category]?.forms?.update?.["values"] || [];
    };

    return (
        <Tabs
            theme={theme}
            aria-label="Tabs with underline"
            variant={
                arrayListItems.length == 0 && relatedItemsAry.length == 0
                    ? "hiddenHeader"
                    : variant
            }
            className={`!w-full ${className}`}
            {...props}
        >
            <TabItem active title="General">
                {relatedItemsData?.length > 0 &&
                    relatedItemsData
                        .filter((item) => item.showAtMainTop === true)
                        .map((item, index) => {
                            return (
                                <div
                                    key={`showAtMainTop_${item.name}_${index}`}
                                >
                                    <GeneralTab
                                        existingValues={item.values}
                                        activationToggle={
                                            config[item.name]?.forms?.update
                                                ?.hasSepareteActivationToggle ||
                                            false
                                        }
                                        formValues={
                                            config[item.name]?.forms?.update
                                                ?.values || []
                                        }
                                        activationList={
                                            config[item.name]?.forms?.update?.[
                                                "activationLists"
                                            ] || []
                                        }
                                        fieldList={
                                            config[item.name]?.forms?.update?.[
                                                "fieldList"
                                            ] || []
                                        }
                                        listInput={item}
                                        category={item.name}
                                        config={config}
                                        updateCb={updateCb}
                                        sourceConfig={item.name}
                                        activeTenantId={activeTenantId}
                                    />
                                </div>
                            );
                        })}
                <GeneralTab
                    existingValues={existingValues}
                    activationToggle={
                        config[category]?.forms?.update
                            ?.hasSepareteActivationToggle
                    }
                    formValues={getAdditionalFormValues()}
                    activationList={
                        config[category]?.forms?.update?.["activationLists"]
                    }
                    fieldList={
                        config[category]?.forms?.update?.["fieldList"] || []
                    }
                    category={category}
                    config={config}
                    updateCb={updateCb}
                    sourceConfig={category}
                    activeTenantId={activeTenantId}
                />

                {/* Render separate sections for showAtMain related items */}
                {relatedItemsData?.length > 0 &&
                    relatedItemsData
                        .filter((item) => item.showAtMain === true)
                        .map((item, index) => {
                            return (
                                <div
                                    key={`showAtMain_${item.name}_${index}`}
                                    className="mt-6 border-t border-gray-600 pt-6"
                                >
                                    <h3 className="text-lg font-semibold mb-4 text-secondary">
                                        {config[item.name]?.data
                                            ?.singularName || item.name}
                                    </h3>
                                    <GeneralTab
                                        existingValues={item.values?.[0] || {}}
                                        activationToggle={
                                            config[item.name]?.forms?.update
                                                ?.hasSepareteActivationToggle ||
                                            false
                                        }
                                        formValues={
                                            config[item.name]?.forms?.update
                                                ?.values || []
                                        }
                                        activationList={
                                            config[item.name]?.forms?.update?.[
                                                "activationLists"
                                            ] || []
                                        }
                                        fieldList={
                                            config[item.name]?.forms?.update?.[
                                                "fieldList"
                                            ] || []
                                        }
                                        category={item.name}
                                        config={config}
                                        updateCb={updateCb}
                                        sourceConfig={item.name}
                                        activeTenantId={activeTenantId}
                                    />
                                </div>
                            );
                        })}
            </TabItem>

            {arrayListItems?.map((item, index) => {
                return (
                    <TabItem
                        className="!w-full"
                        title={item.sectionTitle}
                        key={`$array_list_item_${index}`}
                    >
                        <ArrayList
                            //TODO PASS CONFIG FROM PARENT
                            arrayListItem={item}
                            category={category}
                            formValues={item.values}
                            existingValues={existingValues}
                            updateCb={updateCb}
                            useDrawerToUpdate={item.useDrawerToUpdate}
                            activeTenantId={activeTenantId}
                        ></ArrayList>
                    </TabItem>
                );
            })}
            {relatedItemsData?.length > 0 &&
                relatedItemsData.map((item, index) => {
                    if (
                        item?.showAtMain ||
                        item?.showAtMainTop ||
                        config[item?.name]?.data?.hasNoPermissions
                    )
                        return;
                    return (
                        <TabItem
                            className="!w-full"
                            title={config[item?.name]?.data?.pluralName}
                            key={`related_item${item.name}_${index}`}
                        >
                            <div className="w-full flex justify-between items-center">
                                <RelatedItemWithList
                                    existingValues={
                                        item?.showAsArrayList
                                            ? item?.values
                                            : item?.values[0]
                                    }
                                    category={item?.name}
                                    itemId={item?.values[0]?._id}
                                    updateCb={updateCb}
                                    config={config}
                                    relatedItemsAry={
                                        config[item.name]?.forms?.update
                                            ?.related || []
                                    }
                                    arrayListItems={
                                        config[item.name]?.forms?.update
                                            ?.arrayList || []
                                    }
                                    relatedItem={item}
                                    parentId={itemId}
                                    activeTenantId={activeTenantId}
                                ></RelatedItemWithList>
                                {/*<RelatedItem item={item.values} category={item.name} />*/}
                            </div>
                        </TabItem>
                    );
                })}
        </Tabs>
    );
}

export { MainWithTabs };
