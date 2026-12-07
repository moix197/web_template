import type {
    CustomActionDef,
    DataRecord,
    FieldListSection,
    ItemsTableConfig,
    RelatedSectionDef,
    ResolvedConfigTexts,
    UpdateFormDef,
} from "@moix197/helpers";
import type { DashboardItem, ResolvedClientCategoryConfig } from "./dashboard.types";

/** `T` as the dashboard receives it: texts locale-resolved (see `ResolvedClientCategoryConfig`). */
type Resolved<T> = ResolvedConfigTexts<T>;

/** A section's `itemsTable` as the dashboard lists use it (texts resolved). */
export type ArrayListTable = Resolved<ItemsTableConfig> & {
    /**
     * Forwarded as the tables' `quickMenuData`. No config declares it: quick
     * menus are `{ type: "quickMenu" }` columns in `values`.
     */
    readonly quickMenu?: readonly string[];
};

/** Custom actions as the config declares them, texts resolved. */
export type ArrayListCustomActions = Resolved<readonly CustomActionDef[]>;

/** A `forms.update.fieldList` / `arrayList` section (an embedded array of the record). */
export type DashboardFieldListSection = Omit<Resolved<FieldListSection>, "itemsTable"> & {
    readonly itemsTable?: ArrayListTable;
    /** Read by `GeneralTab`; no config declares it. */
    readonly isRelated?: boolean;
};

/** A `forms.update.related` section (another category's items). */
export type DashboardRelatedSection = Omit<Resolved<RelatedSectionDef>, "itemsTable"> & {
    readonly itemsTable?: ArrayListTable;
};

/** Where a related section renders on the detail page. */
export type RelatedPosition = "showAtMainTop" | "showAtMain" | "regular";

/** `forms.update.related` split by position (see `getRelatedItemsAndOrderByPosition`). */
export type RelatedItemsByPosition = Readonly<
    Partial<Record<RelatedPosition, readonly DashboardRelatedSection[]>>
>;

/** A related section with the rows loaded for it. */
export type RelatedSectionWithValues = DashboardRelatedSection & {
    readonly values: DashboardItem[];
};

/**
 * A section rendered by `ArrayList`: an embedded-array section, or a related
 * section shown as a list (`showAsArrayList`).
 */
export type ArrayListSection = (
    | DashboardFieldListSection
    | RelatedSectionWithValues
) & {
    readonly customActions?: ArrayListCustomActions;
    readonly allowAddNew?: boolean;
    /**
     * Item posted by the "Add New" button instead of opening the create
     * form. No config declares it (the existing ones are commented out).
     */
    readonly newItem?: DataRecord;
};

/**
 * The row a base-ui table hands to `deleteItemCb` / `moveItemCb`; `itemName`
 * is the table's `itemName` prop (the section's `name`, optional in its type).
 */
export type ArrayListRowAction = DashboardItem & {
    readonly index: number;
    readonly itemName: string | undefined;
};

/** `forms.update` with its sections as the dashboard receives them. */
export type DashboardUpdateForm = Omit<
    Resolved<UpdateFormDef>,
    "related" | "fieldList" | "arrayList"
> & {
    readonly related?: readonly DashboardRelatedSection[];
    readonly fieldList?: readonly DashboardFieldListSection[];
    readonly arrayList?: readonly DashboardFieldListSection[];
    /**
     * Read by `MainWithTabs` (forwarded as `GeneralTab.activationList`); no
     * config declares it (the one occurrence is commented out).
     */
    readonly activationLists?: readonly string[];
};

/**
 * A category config as the dashboard components read it: the context's
 * `ResolvedClientCategoryConfig` with its `forms.update` sections typed as
 * the lists render them (the extra keys are optional, so every context
 * config is one).
 */
export type DashboardCategoryConfig = Omit<ResolvedClientCategoryConfig, "forms"> & {
    readonly forms?: Omit<NonNullable<ResolvedClientCategoryConfig["forms"]>, "update"> & {
        readonly update?: DashboardUpdateForm;
    };
};

/** Category name -> `DashboardCategoryConfig` (the context's `config` reads as one). */
export type DashboardConfigMap = Readonly<
    Partial<Record<string, DashboardCategoryConfig>>
>;
