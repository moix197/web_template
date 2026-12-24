import { isRecord, readProperty } from "@moix197/helpers";
import type { CustomActionValueMappingDef, DataRecord } from "@moix197/helpers";

type ItemRecord = DataRecord;

/** The parent values (a record, a nested list section's rows, or `null`); read only through `getNestedValue`. */
export type ParentValues = DataRecord | readonly DataRecord[] | null;

export interface HookConfig {
    readonly valuesToUseForNewItem?: readonly CustomActionValueMappingDef[];
}

function getNestedValue(obj: ItemRecord | ParentValues | undefined, path?: string): unknown {
    if (!path || !obj) return undefined;
    return path
        .split(".")
        .reduce<unknown>((current, key) => readProperty(current, key), obj);
}

function setNestedValue(obj: ItemRecord, path: string, value: unknown) {
    if (!path) return;
    const keys = path.split(".");
    const lastKey = keys.pop();
    if (!lastKey) return;
    const target = keys.reduce<ItemRecord>((current, key) => {
        if (!(key in current)) current[key] = {};
        const next = current[key];
        // A non-object intermediate made the old write throw a TypeError as well.
        if (!isRecord(next)) {
            throw new TypeError(`Cannot set "${path}": "${key}" is not an object`);
        }
        return next;
    }, obj);
    target[lastKey] = value;
}

function renderTemplate(
    template: string,
    sources: (ItemRecord | ParentValues | undefined)[],
): string {
    return template.replace(/\{([^}]+)\}/g, (_: string, path: string) => {
        for (const src of sources) {
            const value = getNestedValue(src, path);
            if (value !== undefined) return String(value);
        }
        return ""; // if not found in any object
    });
}

/**
 * Builds the new item's data from the configured value mappings. The config
 * is never written to: a rendered template is a local value.
 */
export function transformSegmentToTaskData(
    segmentData: ItemRecord,
    hookConfig: HookConfig,
    existingValues: ParentValues | undefined,
): ItemRecord {
    const transformedData: ItemRecord = {};

    hookConfig.valuesToUseForNewItem?.forEach((mapping) => {
        const staticValue = mapping.dynamicVariablesValue
            ? renderTemplate(mapping.dynamicVariablesValue, [segmentData, existingValues])
            : mapping.staticValue;

        if (staticValue !== undefined) {
            // Static values like { keyForNewItem: 'status', staticValue: 'todo' }
            setNestedValue(transformedData, mapping.keyForNewItem, staticValue);
        } else if (mapping.keyToGetValueFrom) {
            // Field mapping like { keyForNewItem: 'event.startAt', keyToGetValueFrom: 'startAt' }
            const value = getNestedValue(
                mapping.useDataFromParent ? existingValues : segmentData,
                mapping.keyToGetValueFrom,
            );
            if (value !== undefined) {
                setNestedValue(transformedData, mapping.keyForNewItem, value);
            }
        }
    });

    return transformedData;
}
