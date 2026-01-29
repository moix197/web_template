export interface RelatedItem {
    id: string;
    title: string;
    category: string;
    path: string;
    icon?: any; // React icon component
    relationshipType: "parent" | "sibling" | "child" | "related";
    metadata?: {
        timestamp?: number;
        parentTitle?: string;
        [key: string]: any;
    };
}

export interface RelatedItemsSection {
    title: string;
    items: RelatedItem[];
    icon?: any;
    collapsible?: boolean;
    defaultExpanded?: boolean;
}

export interface CommandPaletteConfig {
    enabled?: boolean;           // Enable/disable Command Palette (default: true)
    showParent?: boolean;        // Show parent item (default: true)
    showSiblings?: boolean;      // Show sibling items (default: true)
    maxSiblings?: number;        // Limit number of siblings (default: 5)
    parentRelationship?: {
        category: string;        // Parent category name (e.g., "projects")
        foreignKey: string;      // Field in current item linking to parent (e.g., "projectId")
        parentKey?: string;      // Field in parent to match against (default: "_id")
    };
}
