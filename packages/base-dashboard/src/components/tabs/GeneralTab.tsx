import { RelatedListInput, SimpleToggleList } from "@moix197/forms";
import { SimpleToggle } from "@moix197/forms";
import { BasicForm } from "@moix197/forms";
import { SectionBorder } from "@moix197/base-ui";
import { ArrayList } from "../lists/ArrayList";

interface GeneralTabProps {
    existingValues?: any;
    activationToggle: boolean;
    category?: string;
    config?: any;
    updateCb: any;
    resetFormOnSubmit?: boolean;
    formValues: any;
    activationList: any[];
    btnText?: string;
    operationType?: string;
    listInput?: any;
    fieldList?: any[];
    activeTenantId?: string;
    sourceConfig?: string;
}

function GeneralTab({
    existingValues,
    activationToggle,
    category = "",
    config,
    updateCb,
    resetFormOnSubmit = false,
    formValues,
    activationList,
    btnText = "update",
    operationType = "update",
    listInput = {},
    fieldList = [],
    activeTenantId = "",
    sourceConfig,
}: GeneralTabProps) {
    return (
        <div className="flex flex-wrap">
            {activationToggle && (
                <SectionBorder className="w-full">
                    <SimpleToggle
                        value={existingValues?.isActive}
                        keyToToggle={"isActive"}
                        cb={async (item) => {
                            const result = await updateCb(
                                item,
                                category,
                                existingValues?._id && existingValues?._id
                            );
                            return result;
                        }}
                    ></SimpleToggle>
                </SectionBorder>
            )}

            {Object.keys(listInput).length > 0 && existingValues.length > 0 && (
                <SectionBorder className="flex-auto">
                    <RelatedListInput
                        existingValues={existingValues}
                        category={category}
                        activeTenantId={activeTenantId}
                        updateCb={updateCb}
                        relatedItem={listInput}
                        config={config}
                    ></RelatedListInput>
                </SectionBorder>
            )}

            {formValues?.length > 0 &&
                !config?.[category]?.forms?.update?.hideForm && (
                    <SectionBorder className="flex-auto">
                        {
                            <BasicForm
                                formValues={formValues}
                                resetFormOnSubmit={resetFormOnSubmit}
                                existingValues={existingValues}
                                btnText={btnText}
                                operationType={operationType}
                                cb={async (item: any) => {
                                    const result = await updateCb(
                                        item,
                                        category,
                                        existingValues?._id &&
                                            existingValues?._id
                                    );
                                    return result;
                                }}
                            ></BasicForm>
                        }
                    </SectionBorder>
                )}

            {/* Render fieldList ArrayList components inline */}
            {fieldList?.length > 0 &&
                fieldList.map((item, index) => {
                    // Create a wrapper callback that includes array context for fieldList updates
                    const fieldListUpdateCb = async (
                        formItem: any,
                        cat: string,
                        item_id: string,
                        arrayIndex?: number
                    ) => {
                        // If we have an arrayIndex, this is a fieldList array item update
                        if (arrayIndex !== undefined) {
                            const arrayContext = {
                                arrayName: item.name,
                                index: arrayIndex,
                            };
                            return await updateCb(
                                formItem,
                                cat,
                                item_id,
                                arrayContext,
                                existingValues
                            );
                        } else {
                            // Regular update without array context
                            return await updateCb(formItem, cat, item_id);
                        }
                    };

                    return (
                        <SectionBorder
                            key={`fieldList_${item.name}_${index}`}
                            className="w-full mt-4"
                        >
                            <div className="mb-4">
                                <h4 className="text-md font-medium text-secondary capitalize">
                                    {item.sectionTitle || item.name}
                                </h4>
                            </div>
                            <ArrayList
                                arrayListItem={item}
                                category={category}
                                formValues={item.values}
                                existingValues={existingValues}
                                updateCb={fieldListUpdateCb}
                                useDrawerToUpdate={
                                    item.useDrawerToUpdate || false
                                }
                                activeTenantId={activeTenantId}
                                sourceConfig={sourceConfig}
                            />
                        </SectionBorder>
                    );
                })}

            {activationList?.length > 0 &&
                activationList.map((item, index) => {
                    return (
                        <SimpleToggleList
                            key={`${item}_List_${index}`}
                            categoryName={item}
                            className="flex-1"
                            cb={async (item: any) => {
                                const result = await updateCb(
                                    item,
                                    category,
                                    existingValues?._id && existingValues?._id
                                );
                                return result;
                            }}
                            title={`Update ${config[item]?.data?.pluralName} for  ${existingValues.name} ${config[category]?.data?.singularName}`}
                            existingValues={
                                existingValues[item]?.length > 0
                                    ? existingValues[item]
                                    : []
                            }
                            valueToUpdate="_id"
                        ></SimpleToggleList>
                    );
                })}
        </div>
    );
}

export { GeneralTab };
