// Write-only fields (`writeOnly: true`, stored secrets) on the update path.
import { bulkValidate } from "@moix197/validation";
import type { DataRecord } from "@moix197/helpers";
import { listWriteOnlyFields, splitWriteOnlyValues } from "@moix197/helpers/src/writeOnlyFields";

/**
 * Replaces each write-only field by dotted paths of the sub-values the user
 * typed (merged into the stored object by the model), so a blank or untouched
 * one keeps what is stored. Throws when a typed value breaks its own rule.
 */
export function applyWriteOnlyValues(values: DataRecord, cfgForCat: unknown): DataRecord {
    const { values: rest, typed } = splitWriteOnlyValues(values, cfgForCat);
    for (const { path, value, validation } of typed) {
        const [error] = bulkValidate({ value }, { value: { validation } });
        if (error) {
            const [failure] = error.result;
            // Unreachable: a reported field carries at least one failure.
            if (!failure) throw new Error(`- ${path} is not valid`);
            throw new Error(`- ${path} ${failure.message}`);
        }
        rest[path] = value;
    }
    return rest;
}

/** The written values without any write-only one, for realtime patches. */
export function omitWriteOnlyPaths(values: DataRecord, cfgForCat: unknown): DataRecord {
    const names = listWriteOnlyFields(cfgForCat).map((field) => field.name);
    return Object.fromEntries(
        Object.entries(values).filter(([key]) => !names.some((name) => key === name || key.startsWith(`${name}.`))),
    );
}
