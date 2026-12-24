/** itemsTable column types of every registered config have a renderer. */
import { describe, it, expect } from "vitest";
import type { ItemsTableColumnType } from "@moix197/helpers";
import { registeredConfigs } from "./registeredConfigs";

const RENDERED_TYPES: ReadonlySet<string> = new Set([
    "badge",
    "status",
    "date",
    "isActive",
    "indexValueName",
    "quickMenu",
] as const satisfies readonly ItemsTableColumnType[]);


describe("itemsTable column types", () => {
    it("are all types TableHover / StackedList / TimelineList render", () => {
        const unrendered = Object.entries(registeredConfigs).flatMap(([industry, registry]) =>
            Object.entries(registry).flatMap(([category, config]) =>
                (config?.itemsTable?.values ?? []).flatMap((column: unknown) =>
                    typeof column === "object" &&
                    column !== null &&
                    "type" in column &&
                    typeof column.type === "string" &&
                    !RENDERED_TYPES.has(column.type)
                        ? [`${industry}.${category}: ${column.type}`]
                        : [],
                ),
            ),
        );
        expect(unrendered).toEqual([]);
    });
});
