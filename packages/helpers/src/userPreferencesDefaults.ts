/**
 * Default user preferences shape.
 * Used as the fallback when no preferences document exists in the DB.
 *
 * - theme: "system" | "light" | "dark" — controls app color scheme
 * - locale: "" — empty means "use browser default"; non-empty is an explicit override
 * - boxes: Record<string, boolean> — layout box open/closed states keyed by sectionId
 * - activeFilterPresets: Record<string, string> — active filter preset _id keyed by category
 */
export const DEFAULT_PREFERENCES = {
    theme: "system" as "system" | "light" | "dark",
    locale: "",
    boxes: {} as Record<string, boolean>,
    activeFilterPresets: {} as Record<string, string>,
};

export type UserPreferences = typeof DEFAULT_PREFERENCES;
