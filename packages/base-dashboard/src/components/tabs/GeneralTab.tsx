import { RelatedListInput, SimpleToggleList } from "@moix197/forms";
import { SimpleToggle } from "@moix197/forms";
import { BasicForm } from "@moix197/forms";
import { SectionBorder, QuickMenuWithIcons, shouldShowAction } from "@moix197/base-ui";
import { shouldRenderFormHeaderActions } from "@moix197/helpers";
import { ArrayList } from "../lists/ArrayList";
import { PersistentSection } from "../PersistentSection";
import type { UpdateCbOptions, UpdateCbFn } from "../../types/updateCb";

interface GeneralTabProps {
    existingValues?: any;
    activationToggle: boolean;
    category?: string;
    parentCategory?: string;
    config?: any;
    updateCb: UpdateCbFn;
    resetFormOnSubmit?: boolean;
    formValues: any;
    activationList: any[];
    btnText?: string;
    operationType?: string;
    listInput?: any;
    fieldList?: any[];
    activeTenantId?: string;
    sourceConfig?: string;
    isCollapsible?: boolean;
    relatedDataByCategory?: Record<string, any>;
}

function GeneralTab({
    existingValues,
    activationToggle,
    parentCategory = "",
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
    isCollapsible = true,
    relatedDataByCategory,
}: GeneralTabProps) {
    // Generic form-section header-actions capability.
    // Any config that declares forms.update.headerActions gets a QuickMenuWithIcons
    // dropdown in the form section's SectionBorder header via the headerContent slot.
    // No category-specific branching — purely driven by the config shape.
    //
    // Hard-gate findings (Phase 5):
    //   - QuickMenuWithIcons: relatedDataByCategory={} default in its signature;
    //     tolerates {} without crash. Uses useLocale() for locale-aware labels — no
    //     en-only assumption. Will not render an empty trigger because customActions
    //     is only passed when visibleActions.length > 0.
    //   - SectionBorder: headerContent ReactNode slot confirmed optional.
    //   - PersistentSection: PersistentSectionProps = Omit<SectionBorderProps,...> & {sectionId};
    //     headerContent is NOT omitted, so it IS in PersistentSectionProps. {…rest} forwards
    //     it to SectionBorder. Pass-through confirmed; headerContent passed explicitly for clarity.
    const categoryConfig = config?.[category];
    const headerActions = categoryConfig?.forms?.update?.headerActions ?? [];
    const visibleActions = headerActions.filter((a: any) => shouldShowAction(existingValues, a));
    const headerContent =
        shouldRenderFormHeaderActions(categoryConfig, existingValues) && visibleActions.length > 0
            ? (
                <QuickMenuWithIcons
                    item={existingValues}
                    customActions={visibleActions}
                    category={category}
                    activeTenantId={activeTenantId}
                    config={config}
                    existingValues={existingValues}
                    relatedDataByCategory={relatedDataByCategory ?? {}}
                />
            )
            : undefined;
    return (
        <div className="flex flex-wrap">
            {activationToggle && (
                <SectionBorder className="w-full">
                    <SimpleToggle
                        value={existingValues?.isActive}
                        keyToToggle={"isActive"}
                        cb={async (item) => {
                            return await updateCb({
                                data: item,
                                category,
                                itemId: existingValues?._id,
                            });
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
                    <PersistentSection
                        className="flex-auto"
                        collapsible={isCollapsible}
                        sectionId={`${parentCategory}_${category}`}
                        title={`${
                            config
                                ? config[category]?.data?.singularName
                                : category
                        } data`}
                        headerContent={headerContent}
                    >
                        {
                            <BasicForm
                                formValues={formValues}
                                resetFormOnSubmit={resetFormOnSubmit}
                                existingValues={existingValues}
                                btnText={btnText}
                                operationType={operationType}
                                config={config}
                                activeTenant={{ _id: activeTenantId }}
                                cb={async (item: any) => {
                                    return await updateCb({
                                        data: item,
                                        category,
                                        itemId: existingValues?._id,
                                    });
                                }}
                            ></BasicForm>
                        }
                    </PersistentSection>
                )}

            {/* Render fieldList ArrayList components inline */}
            {fieldList?.length > 0 &&
                fieldList.map((item, index) => {
                    const fieldListUpdateCb = async (options: UpdateCbOptions) => {
                        if (options.arrayContext) {
                            return await updateCb({ ...options, parentValues: existingValues });
                        }
                        if (options.activeIndex !== undefined) {
                            const arrayContext = { arrayName: item.name, index: options.activeIndex };
                            return await updateCb({ ...options, arrayContext, parentValues: existingValues });
                        }
                        return await updateCb(options);
                    };

                    return (
                        <ArrayList
                            key={`${item.name.split(" ").join("_")}_${index}`}
                            arrayListItem={item}
                            sectionTitle={item.sectionTitle || item.name}
                            parentCategory={parentCategory}
                            category={category}
                            formValues={item.values}
                            existingValues={existingValues}
                            isRelated={item?.isRelated}
                            updateCb={fieldListUpdateCb}
                            useDrawerToUpdate={item.useDrawerToUpdate || false}
                            activeTenantId={activeTenantId}
                            sourceConfig={sourceConfig}
                            displayMode={item?.itemsTable?.displayMode}
                            allowDisplayModeToggle={
                                item?.itemsTable?.allowDisplayModeToggle
                            }
                        />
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
                                return await updateCb({
                                    data: item,
                                    category,
                                    itemId: existingValues?._id,
                                });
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
