import { RelatedListInput, SimpleToggleList } from "@moix197/forms";
import { SimpleToggle } from "@moix197/forms";
import { BasicForm } from "@moix197/forms";
import { SectionBorder, QuickMenuWithIcons, shouldShowAction } from "@moix197/base-ui";
import {
    shouldRenderFormHeaderActions,
    readProperty,
    readPropertyStrict,
} from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";
import type { QuickMenuCategoryConfig, ResolvedCustomAction } from "@moix197/base-ui/src/types/customActions";
import type {
    CreateFormValues,
    FormsCategoryConfig,
    RelatedItemRow,
} from "@moix197/forms/src/types";
import { ArrayList } from "../lists/ArrayList";
import type { ArrayListValues } from "../lists/ArrayList";
import { PersistentSection } from "../PersistentSection";
import type { UpdateCbOptions, UpdateCbFn } from "../../types/updateCb";
import type { DashboardItem } from "../../types/dashboard.types";
import type { RelatedDataByCategory } from "../../hooks/useRelatedItemsData";
import type {
    DashboardFieldListSection,
    DashboardRelatedSection,
} from "../../types/sections.types";

/**
 * The slice of a (locale-resolved) category config `GeneralTab` reads or
 * forwards (forms and the header quick menu). Callers pass the dashboard's
 * `DashboardConfigMap` or forms' `FormsConfigMap` (`FormModal`).
 */
type GeneralTabCategoryConfig = FormsCategoryConfig &
    QuickMenuCategoryConfig & {
        readonly forms?: {
            readonly update?: {
                readonly headerActions?: readonly ResolvedCustomAction[];
                readonly hideForm?: boolean;
            };
        };
    };

/** Category name -> the config slice `GeneralTab` reads. */
type GeneralTabConfigMap = Readonly<
    Partial<Record<string, GeneralTabCategoryConfig>>
>;

/** The config key `RelatedListInput` reads first (`config[relatedItem.name]`). */
function relatedListKey(listInput: DashboardRelatedSection | Record<string, never>): string {
    return String(listInput.name);
}

/** A non-empty `listInput` is a related section (callers pass one or `{}`). */
function isRelatedSection(
    listInput: DashboardRelatedSection | Record<string, never>,
): listInput is DashboardRelatedSection {
    return Object.keys(listInput).length > 0;
}

/** `existingValues` holds a nested list section's rows (not a record). */
function isRowList(
    values: ArrayListValues | null | undefined,
): values is readonly DashboardItem[] {
    return Array.isArray(values);
}

/** `config` where it was indexed without `?.`: a missing map throws as before. */
function requireConfig(
    config: GeneralTabConfigMap | undefined,
    key: string,
): GeneralTabConfigMap {
    if (config === undefined) {
        throw new TypeError(`Cannot read properties of undefined (reading '${key}')`);
    }
    return config;
}

interface GeneralTabProps {
    /**
     * The record (or, for a nested list section, its rows). The forms
     * drawers pass `null` before a row is picked.
     */
    existingValues?: ArrayListValues | null;
    activationToggle?: boolean;
    category?: string;
    parentCategory?: string;
    config?: GeneralTabConfigMap;
    updateCb: UpdateCbFn;
    resetFormOnSubmit?: boolean;
    /** Fields of the form (`forms.create.values` may be the legacy-quirk method, see `CreateFormValues`). */
    formValues: CreateFormValues | undefined;
    /**
     * Categories with a toggle list (`forms.update.activationLists`). Category
     * names by contract; forms passes its untyped `activationList` through.
     */
    activationList?: readonly unknown[];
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
    // The quirk's method has `length` 0, so the form below never renders it.
    const basicFormValues = typeof formValues === "function" ? [] : formValues;
    const saveRecord = async (item: DataRecord) => {
        return await updateCb({
            data: item,
            category,
            itemId: readProperty(existingValues, "_id"),
        });
    };
    // shouldRenderFormHeaderActions requires a truthy `_id`, which only a
    // record (not null / rows) can have.
    const headerRecord =
        existingValues &&
        !isRowList(existingValues) &&
        shouldRenderFormHeaderActions(categoryConfig, existingValues) &&
        visibleActions.length > 0
            ? existingValues
            : undefined;
    const headerContent = headerRecord
        ? (
            <QuickMenuWithIcons
                item={headerRecord}
                customActions={visibleActions}
                category={category}
                activeTenantId={activeTenantId}
                config={config}
                existingValues={headerRecord}
                relatedDataByCategory={relatedDataByCategory ?? {}}
            />
        )
        : undefined;
    return (
        <div className="flex flex-wrap">
            {activationToggle && (
                <SectionBorder className="w-full">
                    <SimpleToggle
                        value={readProperty(existingValues, "isActive")}
                        keyToToggle={"isActive"}
                        cb={saveRecord}
                    ></SimpleToggle>
                </SectionBorder>
            )}

            {isRelatedSection(listInput) &&
                Number(readPropertyStrict(existingValues, "length")) > 0 &&
                isRowList(existingValues) && (
                <SectionBorder className="flex-auto">
                    <RelatedListInput
                        existingValues={existingValues}
                        category={category}
                        activeTenantId={activeTenantId}
                        updateCb={updateCb}
                        relatedItem={listInput}
                        config={requireConfig(config, relatedListKey(listInput))}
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
                                cb={saveRecord}
                            ></BasicForm>
                        }
                    </PersistentSection>
                )}

            {/* Render fieldList ArrayList components inline */}
            {(fieldList?.length ?? 0) > 0 &&
                fieldList.map((item, index) => {
                    const fieldListUpdateCb = async (options: UpdateCbOptions) => {
                        if (options.arrayContext || options.changeRows) {
                            return await updateCb({ ...options, parentValues: existingValues });
                        }
                        if (options.activeIndex !== undefined) {
                            const arrayContext = { arrayName: item.name, index: options.activeIndex, row: options.activeRow, count: options.activeCount };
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
                    // Category names by contract; `String` keeps any other
                    // value's property-key coercion.
                    const listCategory = String(item);
                    const toggleValues = readPropertyStrict(
                        existingValues,
                        listCategory,
                    );
                    return (
                        <SimpleToggleList
                            key={`${item}_List_${index}`}
                            categoryName={listCategory}
                            className="flex-1"
                            cb={async (item: DataRecord) => {
                                return await updateCb({
                                    data: item,
                                    category,
                                    itemId: readProperty(existingValues, "_id"),
                                });
                            }}
                            title={`Update ${requireConfig(config, listCategory)[listCategory]?.data?.pluralName} for  ${readPropertyStrict(existingValues, "name")} ${requireConfig(config, category)[category]?.data?.singularName}`}
                            existingValues={
                                Array.isArray(toggleValues) &&
                                toggleValues.length > 0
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
