import type {
    DataRecord,
    IdLike,
    ItemsTableColumnDef,
    ResolverCategoryConfig,
} from "@moix197/helpers";
import type {
    ActionItem,
    QuickMenuAction,
    QuickMenuCategoryConfig,
} from "../../types/customActions";

/**
 * A column as the list components receive it: `ItemsTableColumnDef` after the
 * table normalised bare paths and resolved the label for the active locale.
 */
export type TableValue = Omit<ItemsTableColumnDef, "value" | "label" | "type"> & {
    value: string;
    label?: string;
    type?: string;
};

/** A table / list row. `_isPending` marks an optimistic row that is not saved yet. */
export type TableRow = DataRecord & ActionItem & { _id?: IdLike; _isPending?: boolean };

/** Category configs (locale-resolved) the lists read: quick menu flags and select option labels. */
export type TableConfig = Readonly<
    Record<string, (QuickMenuCategoryConfig & ResolverCategoryConfig) | undefined>
>;

/** Props shared by TableHover, StackedList and TimelineList. */
export interface ItemListProps<TRow extends TableRow = TableRow> {
    data: TRow[] | null | undefined;
    valuesToUse: TableValue[];
    indexValueName?: string;
    itemUrl?: string;
    quickMenuData?: readonly string[];
    itemName?: string;
    cb?: (item: TRow, index: number) => void;
    deleteItemCb?: (item: TRow) => void;
    moveItemCb?: (item: TRow, direction: "up" | "down") => void | Promise<void>;
    arrayListActiveItem?: unknown;
    customActions?: readonly QuickMenuAction[];
    sourceConfig?: string;
    sourceField?: string;
    category?: string;
    isRelated: boolean;
    config?: TableConfig;
    existingValues?: DataRecord;
    activeTenantId?: string;
    relatedDataByCategory?: Readonly<Partial<Record<string, readonly unknown[]>>>;
    sortableFields?: string[];
    currentSortField?: string;
    isLoading?: boolean;
    useDrawerToUpdate?: boolean;
    currentSortOrder?: "asc" | "desc";
    onSortChange?: (field: string, order: "asc" | "desc") => void;
    initialLimit?: number;
    indexOffset?: number;
    /** Tenant IANA timezone used to render date-with-time fields. Defaults to "UTC". */
    tenantTz?: string;
    /** Locale for date formatting. Defaults to the active UI locale from useLocale(). */
    locale?: string;
}
