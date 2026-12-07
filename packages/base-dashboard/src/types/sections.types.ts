import type { ComponentProps } from "react";
import type {
    CategoryFormsDef,
    ClientCategoryConfig,
    CustomActionDef,
    DataRecord,
    FieldListSection,
    ItemsTableConfig,
    RelatedSectionDef,
    UpdateFormDef,
} from "@moix197/helpers";
import type { TableHover, TimelineList } from "@moix197/base-ui";
import type { DashboardItem } from "./dashboard.types";

type TableHoverProps = ComponentProps<typeof TableHover>;

/**
 * A section's `itemsTable` as the dashboard lists use it. `ArrayList`
 * forwards parts of it to the base-ui tables and `groupItems`, whose props
 * are narrower than `ItemsTableConfig` (string labels, mutable arrays), so
 * those parts must satisfy both. Config literals typed only as
 * `ItemsTableConfig` are rejected here until base-ui widens those props.
 */
export type ArrayListTable = ItemsTableConfig & {
    readonly highlight?: ItemsTableConfig["highlight"] &
        ComponentProps<typeof TimelineList>["highlight"];
    readonly groupOrder?: ItemsTableConfig["groupOrder"] & string[];
    /**
     * Forwarded as the tables' `quickMenuData`. No config declares it: quick
     * menus are `{ type: "quickMenu" }` columns in `values`.
     */
    readonly quickMenu?: string[];
};

/**
 * A value the dashboard forwards to a base-ui / forms prop whose type no
 * honest type of that value satisfies. Each use is a local `const x:
 * ForeignPropValue = ...` (or a builder returning it) next to the JSX that
 * forwards it, so the evaluation order is unchanged. The mismatches:
 * - config maps (`FormsConfigMap`, the tables' / quick menu's config):
 *   `DashboardCategoryConfig` types form fields, sections and custom actions
 *   unresolved (`ConfigText`) and keeps the `forms.create: []` legacy quirk,
 *   while forms / base-ui take resolved (`string`) texts and base-ui's
 *   `ResolverCategoryConfig` takes mutable arrays. The same holds for the
 *   field lists (`BasicForm.formValues`, `FormModal.itemValues`), sections
 *   (`FormDrawer.updateValues`, `RelatedListInput.relatedItem`,
 *   `RelatedListInputGroup.groupConfig`, `SelectionGridRelatedWrapper`) and
 *   actions (`QuickMenuWithIcons.customActions`);
 * - rows: forms' `RelatedItemRow` / base-ui's `FileItem` / `CommentRecord`
 *   require fields (`_id`, `name`, `path`, `createdAt`) `DashboardItem` does
 *   not promise; the tables take mutable `TRow[]` and a single parent
 *   record, while the list's source is read off the record (`unknown`) and
 *   the parent may be the related rows array or `null`;
 *   `SimpleToggleList.existingValues` (`unknown[]`) gets a record field read
 *   as `unknown`;
 * - callbacks: forms' `SimpleToggle.cb` / `BasicForm.cb` must resolve with
 *   a save result and `FormModal.cb` hands over `unknown`, while `updateCb`
 *   resolves with `unknown` and `ArrayList.newItemCb` takes a record;
 * - base-ui tables' `valuesToUse` (required `TableValue[]` of object
 *   columns): sections without an `itemsTable` forward `undefined`;
 * - `DropdownButton.triggerLabel` (`string`): a column label is `ConfigText`;
 * - `FileListDisplay.itemId` (`string`): unset while no parent row is loaded;
 * - `QuickMenuWithIcons.relatedDataByCategory` (`Record<string, unknown[]>`):
 *   the loaded related rows map is partial.
 * Narrow each use once base-ui / forms widen those props, or once
 * `DashboardCategoryConfig` models the locale-resolved config.
 */
export type ForeignPropValue = any;

/** Custom actions as the config declares them and the base-ui tables take them. */
export type ArrayListCustomActions = readonly CustomActionDef[] &
    NonNullable<TableHoverProps["customActions"]>;

/**
 * Section text as the dashboard receives it: the client config goes through
 * `resolveConfigLocales` (apps/base-app `DashboardContext`), which turns every
 * `ConfigText` into the active locale's string.
 */
type ResolvedSectionText = {
    readonly label?: string;
    readonly sectionTitle?: string;
    readonly sectionTitleSingular?: string;
};

/** A `forms.update.fieldList` / `arrayList` section (an embedded array of the record). */
export type DashboardFieldListSection = Omit<
    FieldListSection,
    keyof ResolvedSectionText | "itemsTable"
> &
    ResolvedSectionText & {
    readonly itemsTable?: ArrayListTable;
    /** Read by `GeneralTab`; no config declares it. */
    readonly isRelated?: boolean;
};

/** A `forms.update.related` section (another category's items). */
export type DashboardRelatedSection = Omit<
    RelatedSectionDef,
    keyof ResolvedSectionText | "itemsTable" | "customActions"
> &
    ResolvedSectionText & {
    readonly itemsTable?: ArrayListTable;
    readonly customActions?: ArrayListCustomActions;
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

/** The row a base-ui table hands to `deleteItemCb` / `moveItemCb`. */
export type ArrayListRowAction = DashboardItem & {
    readonly index: number;
    readonly itemName: string;
};

/** `forms.update` with its sections as the dashboard receives them. */
export type DashboardUpdateForm = Omit<
    UpdateFormDef,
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
 * A category config as the dashboard components read it: the role-filtered
 * client config (`ClientCategoryConfig`) after `resolveConfigLocales`, with
 * its `forms.update` sections typed as the lists render them.
 */
export type DashboardCategoryConfig = Omit<ClientCategoryConfig, "forms" | "data"> & {
    readonly data: Omit<
        ClientCategoryConfig["data"],
        "singularName" | "pluralName"
    > & {
        readonly singularName: string;
        readonly pluralName: string;
    };
    readonly forms?: Omit<CategoryFormsDef, "update"> & {
        readonly update?: DashboardUpdateForm;
    };
};

/** Category name -> `DashboardCategoryConfig` (the context's `config`). */
export type DashboardConfigMap = Readonly<
    Partial<Record<string, DashboardCategoryConfig>>
>;
