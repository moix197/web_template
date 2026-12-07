import { RelatedListInput, SimpleToggleList } from "@moix197/forms";
import { SimpleToggle } from "@moix197/forms";
import { BasicForm } from "@moix197/forms";
import { SectionBorder, QuickMenuWithIcons, shouldShowAction } from "@moix197/base-ui";
import {
    shouldRenderFormHeaderActions,
    readProperty,
    readPropertyStrict,
} from "@moix197/helpers";
import type { DataRecord, FieldDef } from "@moix197/helpers";
import { ArrayList } from "../lists/ArrayList";
import type { ArrayListValues } from "../lists/ArrayList";
import { PersistentSection } from "../PersistentSection";
import type { UpdateCbOptions, UpdateCbFn } from "../../types/updateCb";
import type { RelatedDataByCategory } from "../../hooks/useRelatedItemsData";
import type {
    DashboardConfigMap,
    DashboardFieldListSection,
    DashboardRelatedSection,
    ForeignPropValue,
} from "../../types/sections.types";

/** `config` where it was indexed without `?.`: a missing map throws as before. */
function requireConfig(
    config: DashboardConfigMap | undefined,
    key: string,
): DashboardConfigMap {
    if (config === undefined) {
        throw new TypeError(`Cannot read properties of undefined (reading '${key}')`);
    }
    return config;
}

interface GeneralTabProps {
    /** The record (or, for a nested list section, its rows). */
    existingValues?: ArrayListValues;
    activationToggle?: boolean;
    category?: string;
    parentCategory?: string;
    config?: DashboardConfigMap;
    updateCb: UpdateCbFn;
    resetFormOnSubmit?: boolean;
    formValues: readonly FieldDef[];
    /** Categories with a toggle list (`forms.update.activationLists`). */
    activationList?: readonly string[];
    btnText?: string;
    operationType?: string;
    listInput?: DashboardRelatedSection | Record<string, never>;
    fieldList?: readonly DashboardFieldListSection[];
    activeTenantId?: string;
    sourceConfig?: string;
    isCollapsible?: boolean;
    relatedDataByCategory?: RelatedDataByCategory;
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
    const visibleActions = headerActions.filter((a) => shouldShowAction(existingValues, a));
    const isActiveValue: ForeignPropValue = readProperty(existingValues, "isActive");
    const listInputValues: ForeignPropValue = existingValues;
    const basicFormValues: ForeignPropValue = formValues;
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
                        value={isActiveValue}
                        keyToToggle={"isActive"}
                        cb={async (item) => {
                            return await updateCb({
                                data: item,
                                category,
                                itemId: readProperty(existingValues, "_id"),
                            });
                        }}
                    ></SimpleToggle>
                </SectionBorder>
            )}

            {Object.keys(listInput).length > 0 &&
                Number(readPropertyStrict(existingValues, "length")) > 0 && (
                <SectionBorder className="flex-auto">
                    <RelatedListInput
                        existingValues={listInputValues}
                        category={category}
                        activeTenantId={activeTenantId}
                        updateCb={updateCb}
                        relatedItem={listInput}
                        config={config}
                    ></RelatedListInput>
                </SectionBorder>
            )}

            {(formValues?.length ?? 0) > 0 &&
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
                                formValues={basicFormValues}
                                resetFormOnSubmit={resetFormOnSubmit}
                                existingValues={existingValues}
                                btnText={btnText}
                                operationType={operationType}
                                config={config}
                                activeTenant={{ _id: activeTenantId }}
                                cb={async (item: DataRecord) => {
                                    return await updateCb({
                                        data: item,
                                        category,
                                        itemId: readProperty(existingValues, "_id"),
                                    });
                                }}
                            ></BasicForm>
                        }
                    </PersistentSection>
                )}

            {/* Render fieldList ArrayList components inline */}
            {(fieldList?.length ?? 0) > 0 &&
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

            {(activationList?.length ?? 0) > 0 &&
                activationList?.map((item, index) => {
                    const toggleValues: ForeignPropValue = readPropertyStrict(
                        existingValues,
                        item,
                    );
                    return (
                        <SimpleToggleList
                            key={`${item}_List_${index}`}
                            categoryName={item}
                            className="flex-1"
                            cb={async (item: DataRecord) => {
                                return await updateCb({
                                    data: item,
                                    category,
                                    itemId: readProperty(existingValues, "_id"),
                                });
                            }}
                            title={`Update ${requireConfig(config, item)[item]?.data?.pluralName} for  ${readPropertyStrict(existingValues, "name")} ${requireConfig(config, category)[category]?.data?.singularName}`}
                            existingValues={
                                toggleValues?.length > 0
                                    ? toggleValues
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
