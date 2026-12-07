import type {
    DataRecord,
    EmptyItemsTableColumn,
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
 * A column definition as the list components receive it: `ItemsTableColumnDef`
 * with its label resolved for the active locale. `value` is absent on
 * `quickMenu` columns (reads then use the key `"undefined"`, as before).
 */
export type TableValue = Omit<ItemsTableColumnDef, "label" | "type"> & {
    label?: string;
    type?: string;
};

/**
 * A column: a definition, or a bare value path (e.g. `"name"`). Only
 * TableHover renders a bare path's value; its definition fields read as
 * `undefined` everywhere (see `columnDef`), as do an empty (`{}`) column's.
 */
export type TableColumn = string | TableValue | EmptyItemsTableColumn;

/** A table / list row. `_isPending` marks an optimistic row that is not saved yet. */
export type TableRow = DataRecord & ActionItem & { _id?: IdLike; _isPending?: boolean };

/** The row a quick-menu action hands to `deleteItemCb` / `moveItemCb`: the row plus its index and the list's `itemName`. */
export type TableRowAction<TRow extends TableRow = TableRow> = TRow & {
    index: number;
    itemName: string | undefined;
};

/** The parent values forwarded to the quick menu: a record, a nested list section's rows, or `null` (none yet). */
export type TableParentValues = DataRecord | readonly DataRecord[] | null;

/** Category configs (locale-resolved) the lists read: quick menu flags and select option labels. */
export type TableConfig = Readonly<
    Record<string, (QuickMenuCategoryConfig & ResolverCategoryConfig) | undefined>
>;

/** Props shared by TableHover, StackedList and TimelineList. */
export interface ItemListProps<TRow extends TableRow = TableRow> {
    data: readonly TRow[] | null | undefined;
    /** The columns; `undefined` renders no column (TableHover throws when `indexValueName` is set, as before). */
    valuesToUse: readonly TableColumn[] | undefined;
    indexValueName?: string;
    itemUrl?: string;
    quickMenuData?: readonly string[];
    itemName?: string;
    cb?: (item: TRow, index: number) => void;
    deleteItemCb?: (item: TableRowAction<TRow>) => void;
    moveItemCb?: (item: TableRowAction<TRow>, direction: "up" | "down") => void | Promise<void>;
    arrayListActiveItem?: unknown;
    customActions?: readonly QuickMenuAction[];
    sourceConfig?: string;
    sourceField?: string;
    category?: string;
    isRelated: boolean;
    config?: TableConfig;
    existingValues?: TableParentValues;
    activeTenantId?: string;
    relatedDataByCategory?: Readonly<Partial<Record<string, readonly unknown[]>>>;
    sortableFields?: readonly (string | undefined)[];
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
