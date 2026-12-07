import type { CommandPaletteConfigDef, ConfigIcon, DataRecord } from "@moix197/helpers";

export interface RelatedItem {
    id: string;
    title: string;
    category: string;
    path: string;
    icon?: ConfigIcon; // React icon component
    relationshipType: "parent" | "sibling" | "child" | "related";
    metadata?: {
        timestamp?: number;
        parentTitle?: string;
        [key: string]: unknown;
    };
}

export interface RelatedItemsSection {
    title: string;
    items: RelatedItem[];
    icon?: ConfigIcon;
    collapsible?: boolean;
    defaultExpanded?: boolean;
}

/**
 * Enable/disable Command Palette (default: true), show parent / siblings,
 * `maxSiblings` (default: 5) and the `parentRelationship` link (see
 * `CommandPaletteConfigDef`).
 */
export type CommandPaletteConfig = CommandPaletteConfigDef;

/**
 * The part of a category config the command palette reads from the dashboard
 * context. `data.titleField` is read by the palette but is not a declared
 * `CategoryDataDef` key (no config sets it, so the "title" fallback always wins).
 */
export interface PaletteCategoryConfig {
    readonly data?: {
        readonly titleField?: string;
        readonly pluralName?: string;
        readonly singularName?: string;
        readonly icon?: ConfigIcon;
    };
    readonly commandPaletteConfig?: CommandPaletteConfigDef;
}

/** The part of the dashboard data context the command palette uses. */
export interface PaletteDashboardContext {
    readonly config?: Readonly<Record<string, PaletteCategoryConfig | undefined>>;
    readonly getAllItems?: (
        category: string,
        data?: DataRecord,
    ) => Promise<{ readonly data?: readonly DataRecord[] | null } | undefined>;
}
