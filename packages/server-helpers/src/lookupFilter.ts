/**
 * Filters for hook lookups whose keys are filled from item values
 * (`fromDbValues`, `newItemsFromArray.sourceFromDb`, notification enrichment).
 * A missing value must never reach the DB: the driver sends `undefined` as
 * `null`, and `{ field: null }` matches every document without that field
 * (an arbitrary document of the tenant). `{ _id: undefined }` matches nothing.
 */
import { isHookValueEmpty } from "@moix197/helpers/src/hookCondition";

export interface LookupKeyPath {
    readonly key: string;
    readonly value: string;
}

export interface LookupFilter {
    filter: Record<string, unknown>;
    /** `dynamicData` value paths that resolved to undefined / null / "" / []. */
    missing: string[];
}

/** `base` (literal `data`) plus each `dynamicData` key read through `read(valuePath)`; empty values are left out. */
export function buildLookupFilter(
    base: Readonly<Record<string, unknown>> | undefined,
    dynamicData: readonly LookupKeyPath[] | undefined,
    read: (valuePath: string) => unknown,
): LookupFilter {
    const filter: Record<string, unknown> = { ...(base ?? {}) };
    const missing: string[] = [];
    for (const { key, value } of dynamicData ?? []) {
        const resolved = read(value);
        if (isHookValueEmpty(resolved)) missing.push(value);
        else filter[key] = resolved;
    }
    return { filter, missing };
}
