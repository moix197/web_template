import dynamic from "next/dynamic";
import {
    checkIfMongooseObjAndReturnIt,
    generateInviteToken,
    getByPath,
    slugify,
} from "./utils";

// ---------- rule functions (simple, pure) ----------
type RuleFn = (args: {
    workingValues: Record<string, unknown>; // the object we're basing values on
    valueToUse?: string; // source field (when needed)
    params?: Record<string, unknown>; // extra params, e.g. { days: 30 }
    user?: any; // optional user context
}) => unknown;

const ruleFunctions: Record<string, RuleFn> = {
    slug: ({ workingValues, valueToUse }) => {
        if (!valueToUse) return undefined;
        const source = workingValues[valueToUse];
        if (typeof source !== "string") return undefined;
        return slugify(source);
    },

    futureDate: ({ params }) => {
        const days = typeof params?.days === "number" ? params.days : 7;
        const d = new Date();
        d.setDate(d.getDate() + days);
        return d;
    },

    tokenHash: () => {
        const tokenValues = generateInviteToken();
        return tokenValues;
    },

    userId: ({ user }) => user?.id,

    dateToYearMonthString: ({ workingValues, valueToUse }) => {
        if (!valueToUse) return undefined;
        const source = workingValues[valueToUse];
        if (!source) return undefined;

        let date: Date;
        if (source instanceof Date) {
            date = source;
        } else if (typeof source === "string") {
            date = new Date(source);
        } else {
            return undefined;
        }

        if (isNaN(date.getTime())) return undefined;

        // Use UTC methods to avoid timezone shifts for date-only values
        const year = date.getUTCFullYear();
        const month = String(date.getUTCMonth() + 1).padStart(2, "0");
        return `${year}-${month}`;
    },

    // add more configs here as you need them…
};

// ---------- one builder to rule them all ----------
/**
 * Builds a payload object from:
 * - insertedItemValues: take values from workingValues (supports nested paths)
 * - userValues:         take values from user context
 * - staticValues:       assign literals
 * - modifiedValues:     run ruleFunctions and assign results
 *
 * Works for both beforeNew and afterNew:
 *  - beforeNew: pass workingValues = validated values
 *  - afterNew:  pass workingValues = inserted item (so "_id" exists)
 */
async function buildValuesFromConfig(
    ruleConfig: {
        insertedItemValues?: Record<string, any>;
        userValues?: Record<string, any>;
        staticValues?: Record<string, any>;
        fromDbValues?: Array<{
            name: string;
            data: Record<string, any>;
            valuesToUse: Array<{
                key: string;
                value: string;
            }>;
        }>;
        modifiedValues?: Array<{
            name: string;
            rule: string;
            valueToUse?: string;
            params?: Record<string, unknown>;
        }>;
    },
    workingValues: Record<string, unknown>,
    user?: any,
    getCb?: (any) => Promise<any>,
    models?: any
) {
    //TODO remove models from here after injecting it into the DB package
    const output: Record<string, unknown> = {};

    // 1) from workingValues (inserted or pre-insert) — supports nested paths
    if (ruleConfig.insertedItemValues) {
        for (const [fieldName, mapping] of Object.entries(
            ruleConfig.insertedItemValues
        )) {
            const resolved =
                typeof mapping === "string"
                    ? getByPath(workingValues, mapping)
                    : mapping;

            if (resolved !== undefined) output[fieldName] = resolved;
        }
    }

    // 2) from user context (supports nested paths if you choose to pass dot paths)
    if (ruleConfig.userValues) {
        for (const [fieldName, mapping] of Object.entries(
            ruleConfig.userValues
        )) {
            const resolved =
                typeof mapping === "string"
                    ? getByPath(user, mapping)
                    : mapping;
            if (resolved !== undefined) output[fieldName] = resolved;
        }
    }

    // 3) static literals
    if (ruleConfig.staticValues) {
        for (const [fieldName, literal] of Object.entries(
            ruleConfig.staticValues
        )) {
            output[fieldName] = literal;
        }
    }

    // 4) modified values via rule functions
    if (ruleConfig.modifiedValues?.length) {
        for (const modified of ruleConfig.modifiedValues) {
            const run = ruleFunctions[modified.rule];
            if (!run) continue;
            const computed = run({
                workingValues,
                valueToUse: modified.valueToUse,
                params: modified.params,
                user,
            });
            if (computed !== undefined) {
                output[modified.name] = computed;
            }
        }
    }

    if (ruleConfig.fromDbValues?.length) {
        for (const item of ruleConfig.fromDbValues) {
            const tempData = item?.data || {};
            if (item?.dynamicData) {
                for (const dataitem of item.dynamicData) {
                    tempData[dataitem?.key] = workingValues[dataitem?.value];
                }
            }
            const result = await getCb({
                category: item.name,
                data: tempData,
                models,
                skipNotFound: item?.skipNotFound || false,
            });
            if (result) {
                for (const value of item.valuesToUse) {
                    output[value?.key] = result[value?.value];
                }
            }
        }
    }

    return output;
}

async function runConfigActions(options: {
    config: any[] | undefined;
    values: Record<string, unknown>;
    user?: any;
    cb?: (args: {
        category: string;
        data: Record<string, unknown>;
        models: any;
    }) => Promise<any>;
    getCb: () => Promise<any>;
    models?: any;
}) {
    const { config, values, user, cb, getCb, models } = options;

    const resultValues: Record<string, unknown> =
        checkIfMongooseObjAndReturnIt(values);

    if (!Array.isArray(config) || config.length === 0) {
        return resultValues;
    }

    for (const modType of config) {
        if (!modType?.type) continue;

        // Build the values this config wants to apply/create
        const computed = await buildValuesFromConfig(
            modType,
            resultValues,
            user,
            getCb,
            models
        );

        if (modType?.type === "addValue") {
            if (typeof computed === "object" && !Array.isArray(computed)) {
                Object.assign(resultValues, computed);
            }
            continue;
        }

        if (modType?.type === "newItem") {
            if (!cb || !models) {
                console.warn(
                    "[runConfigActions] 'newItem' skipped: cb/models not provided."
                );
                continue;
            }
            // Create a separate record (works in before or after)
            if (typeof computed === "object" && !Array.isArray(computed)) {
                await cb({
                    category: modType.category,
                    data: computed,
                    models,
                });
            }
            continue;
        }
    }

    return resultValues;
}

export { buildValuesFromConfig, runConfigActions };
