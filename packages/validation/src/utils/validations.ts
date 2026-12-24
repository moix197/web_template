import {
    bulkValidate,
    type FieldValidationError,
    type ValidationRules,
} from "./formSubmission";
import { isRecord as isObjectLike } from "@moix197/helpers/src/configHelpers/readFormFields";
import { getNestedValue, setNestedValue, zonedWallClockToUtc, type ValidatedFieldDef } from "@moix197/helpers";
import { sanitizeRichTextHtml } from "@moix197/helpers/src/sanitizeHtml";
import { isValueEmpty } from "../rules/fieldRule";
import { defaultRuleContext } from "../rules/ruleContext";
import {
    buildFieldRulesSchema,
    issuesToFieldErrors,
    ACTIVE_TOGGLE_FIELD,
    ITEM_ID_FIELD,
    readFormsDef,
    toSchemaField,
    type ArraySection,
    type SchemaField,
} from "../schema/buildCategorySchema";

// Resolves a dynamic options source (e.g. "roles") to its allowed options.
// Return undefined when the source cannot be resolved: the field then keeps
// its previous behaviour (validated by its `validation` type only).
export type OptionsResolver = (
    source: string,
) => Array<string | { value: string; name?: unknown }> | undefined;

/** What a form submit callback may report back (`err` marks a handled failure). */
export interface FormActionResult {
    err?: boolean;
    message?: string;
    title?: string;
}

interface validateFormAndLaunchActionsProps<
    TState,
    TResult extends FormActionResult | null | undefined | void,
> {
    state: TState;
    validationValues: ValidationRules;
    successCb?: (state: TState) => TResult | Promise<TResult>;
    errorCb?: (errorObj: {
        err: boolean;
        message: string;
        title: string;
    }) => void;
    showErrorNotification?: boolean;
}

async function validateFormAndLaunchActions<
    TState,
    TResult extends FormActionResult | null | undefined | void,
>({
    state,
    validationValues,
    successCb,
    errorCb,
}: validateFormAndLaunchActionsProps<TState, TResult>): Promise<
    TResult | { err: true; message: string; title: string }
> {
    const errResult = bulkValidate(state, validationValues);

    if (errResult?.length == 0 && successCb) {
        const response = await successCb(state);
        return response;
    }

    const errorObj = {
        err: true as const,
        message: buildErrorMessageFromArray(errResult, (name) =>
            isValueEmpty(getNestedValue(state, name))
                ? validationValues[name]?.emptyMessage
                : undefined,
        ),
        title: "Validation Error",
    };

    if (errorCb) {
        errorCb(errorObj);
    }

    return errorObj;
}

/** One line per failed field: `messageFor` it, else its name and its first failing rule. */
function buildErrorMessageFromArray(
    errResult: FieldValidationError[],
    messageFor?: (fieldName: string) => string | undefined,
) {
    const messageToShow: string[] = [];

    for (const item of errResult) {
        if (errResult[0]?.err) {
            const firstResult = item.result[0];
            if (!firstResult) {
                throw new TypeError("Cannot read properties of undefined (reading 'message')");
            }
            const line = messageFor?.(item.name) ?? `${item.name} ${firstResult.message}`;
            messageToShow.push(`- ${line}\n`);
        }
    }

    return messageToShow.join("");
}

/** The field slice validation reads (shared config type; `required` defaults to true). */
export type FieldDef = ValidatedFieldDef;

type FieldRulesSchema = ReturnType<typeof buildFieldRulesSchema>;

/** The generated per-field schema (same rules and order as `bulkValidate`). */
function buildServerFieldsSchema(fields: readonly SchemaField[]): FieldRulesSchema {
    return buildFieldRulesSchema(fields, defaultRuleContext);
}

/** Parses `data` and returns the engine's per-field errors (`[]` when valid). */
function fieldErrors(schema: FieldRulesSchema, data: unknown): FieldValidationError[] {
    const parsed = schema.safeParse(data);
    return parsed.success ? [] : issuesToFieldErrors(parsed.error.issues);
}

// Small helpers
function pickAllowed(obj: Record<string, unknown>, allowed: string[]) {
    const out: Record<string, unknown> = {};
    for (const k of allowed) {
        // Handle both flat and nested field names
        // For nested fields like "event.location.name", use getNestedValue
        // For flat fields, fallback to direct property access
        const value = getNestedValue(obj, k);
        if (value !== undefined) {
            // Use setNestedValue to maintain the nested structure in output
            setNestedValue(out, k, value);
        } else if (Object.prototype.hasOwnProperty.call(obj, k)) {
            // Fallback for flat fields that getNestedValue might not handle
            out[k] = obj[k];
        }
    }
    return out;
}

// Run every "richText" field through the allow-list sanitizer before it is stored
function sanitizeRichTextFields(
    values: Record<string, unknown>,
    fieldDefs: readonly FieldDef[],
): Record<string, unknown> {
    const sanitized = { ...values };
    for (const field of fieldDefs) {
        if (field.validation !== "richText") continue;
        const value = getNestedValue(values, field.name);
        if (typeof value === "string") {
            setNestedValue(sanitized, field.name, sanitizeRichTextHtml(value));
        }
    }
    return sanitized;
}

// Convert string dates back to Date objects for fields with type "date"
function convertStringDatesToDateObjects(
    values: Record<string, unknown>,
    fieldDefs: readonly FieldDef[],
    tenantTimezone?: string,
): Record<string, unknown> {
    const converted = { ...values };

    for (const field of fieldDefs) {
        // Check if field is a date field (either validation or type property)
        const isDateField =
            field.validation === "date" || field.type === "date";

        if (isDateField) {
            // Use getNestedValue to handle both flat and nested field names
            const value = getNestedValue(values, field.name);

            if (value) {
                // Convert string to Date object if it's a string
                if (typeof value === "string" && value.trim() !== "") {
                    let date: Date;

                    // If it's an ISO string (YYYY-MM-DD), parse it as UTC at noon to avoid timezone shifts
                    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
                        // date-only: YYYY-MM-DD stored as UTC-noon, tenant-tz not applied
                        // The regex above guarantees three numeric parts.
                        const [year = NaN, month = NaN, day = NaN] = value.split("-").map(Number);
                        date = new Date(
                            Date.UTC(year, month - 1, day, 12, 0, 0),
                        );
                    } else {
                        // wall-clock re-interpretation: InputDate emits browser-local ISO; we re-anchor to tenant-tz
                        date = zonedWallClockToUtc(
                            new Date(value),
                            tenantTimezone ?? "UTC",
                        );
                    }

                    if (!isNaN(date.getTime())) {
                        // Use setNestedValue to maintain nested structure
                        setNestedValue(converted, field.name, date);
                    }
                }
            }
        }
    }

    return converted;
}

function validateValuesFromDataModelAndReturnOnlyValidOnes({
    configs,
    category,
    values,
    validFields,
    valueType = "update", // "new" or "update"
    tenantTimezone,
    resolveOptions,
}: {
    configs: Record<string, unknown>;
    category: string;
    values: object;
    validFields: readonly FieldDef[] | undefined; // usually configs[category].forms[valueType].values
    valueType?: string;
    // Tenant IANA timezone used to re-anchor date-with-time fields at save.
    // Optional: callers without date-with-time fields can omit it (falls back to UTC).
    tenantTimezone?: string;
    // Optional resolver for string option sources (e.g. "roles"), injected by
    // the caller so this package stays decoupled from registries and the DB.
    resolveOptions?: OptionsResolver;
}) {
    if (!configs[category]) {
        throw new Error("Sorry, we cannot update this item at the time.");
    }

    // `values` is a plain request payload; widened so fields can be read by name.
    const payload = values as Record<string, unknown>;

    const formDef = readFormsDef(configs[category], valueType);
    const allowIsActiveToggle = !!formDef?.hasSepareteActivationToggle;
    const arrayList: readonly ArraySection[] = formDef?.arrayList || [];
    const fieldList: readonly ArraySection[] = formDef?.fieldList || [];

    // Combine arrayList and fieldList for unified processing
    const allArraySections = [...arrayList, ...fieldList];

    const sectionByName = new Map<string, ArraySection>(
        allArraySections.map((s) => [s.name, s]),
    );

    // ------------------------------------------------------------
    // 1) Partition payload into: top-level candidates and array candidates
    // ------------------------------------------------------------
    const topFieldNames = [
        ...(Array.isArray(validFields) ? validFields.map((f: FieldDef) => f.name) : []),
        ...(allowIsActiveToggle ? ["isActive"] : []),
    ];

    const providedTop = pickAllowed(payload, topFieldNames);
    const topProvidedCount = Object.keys(providedTop).length;

    const arrayCandidates: Record<string, unknown> = {};
    let arraysProvided = false;
    for (const [key, val] of Object.entries(payload)) {
        const section = sectionByName.get(key);
        if (!section) continue;
        if (val === undefined) continue;
        if (!Array.isArray(val)) {
            // If they passed a non-array to an array section, we’ll validate and error below.
            arrayCandidates[key] = val;
            arraysProvided = true;
            continue;
        }
        arrayCandidates[key] = val;
        arraysProvided = true;
    }

    // ------------------------------------------------------------
    // 2) Validate arrays (if provided)
    //    - allow only fields from section schema + _id + isActive
    //    - validate with section rules + objectId/boolean
    // ------------------------------------------------------------
    const arrayResult: Record<string, Array<Record<string, unknown>>> = {};
    const arrayErrors: string[] = [];

    if (arraysProvided) {
        for (const [key, itemsMaybe] of Object.entries(arrayCandidates)) {
            const section = sectionByName.get(key);
            if (!section) continue; // safety

            const items: unknown[] | null = Array.isArray(itemsMaybe)
                ? itemsMaybe
                : null;
            if (!items) {
                arrayErrors.push(`${key} must be an array.`);
                continue;
            }

            // Item rules from the section schema, plus the technical fields (last wins, as before)
            const itemFields: SchemaField[] = [
                ...(section.values || []).map((f) => toSchemaField(f, resolveOptions)),
                ITEM_ID_FIELD,
                ...(section.hasSepareteActivationToggle ? [ACTIVE_TOGGLE_FIELD] : []),
            ];

            const allowedItemKeys = new Set(itemFields.map((f) => f.name));
            const itemSchema = buildServerFieldsSchema(itemFields);
            const cleaned: Array<Record<string, unknown>> = [];

            items.forEach((raw) => {
                const it = isObjectLike(raw) ? raw : {};

                // validate only present keys defined in the map
                const filteredItem = pickAllowed(
                    it,
                    Array.from(allowedItemKeys),
                );

                // Convert string dates to Date objects for array items
                const convertedItem = convertStringDatesToDateObjects(
                    filteredItem,
                    section.values || [],
                    tenantTimezone,
                );

                const errs = fieldErrors(itemSchema, convertedItem);
                if (errs.length > 0) {
                    const msg = buildErrorMessageFromArray(errs);
                    arrayErrors.push(msg);
                } else {
                    cleaned.push(
                        sanitizeRichTextFields(
                            convertedItem,
                            section.values || [],
                        ),
                    );
                }
            });

            arrayResult[key] = cleaned;
        }
    }

    const arraysAreValid = arraysProvided && arrayErrors.length === 0;

    // ------------------------------------------------------------
    // 3) Validate top-level only if they actually sent any top fields
    // ------------------------------------------------------------
    let topResult: Record<string, unknown> = {};
    let topErrors: string | null = null;

    if (
        topProvidedCount > 0 &&
        Array.isArray(validFields) &&
        validFields.length > 0
    ) {
        // Only create validation rules for fields that are actually provided

        const topFields: SchemaField[] = validFields
            .filter((f: FieldDef) => f.name in providedTop)
            .map((f: FieldDef) => toSchemaField(f, resolveOptions));

        if (allowIsActiveToggle && "isActive" in providedTop) {
            topFields.push(ACTIVE_TOGGLE_FIELD); // accept { isActive: true/false }
        }

        // Convert string dates to Date objects before validation
        const convertedTop = convertStringDatesToDateObjects(
            providedTop,
            validFields,
            tenantTimezone,
        );

        // Apply the same pattern as array validation - use pickAllowed to get unflattened structure
        // This ensures the rules read properly structured nested data
        const unflattenedData = pickAllowed(
            convertedTop,
            topFields.map((f) => f.name),
        );

        // Validate the unflattened data with the generated schema (same pattern as array validation)
        const errs = fieldErrors(buildServerFieldsSchema(topFields), unflattenedData);
        if (errs.length > 0) {
            topErrors = buildErrorMessageFromArray(errs);
        } else {
            // Keep the nested structure in the result
            topResult = sanitizeRichTextFields(convertedTop, validFields);
        }
    }

    // ------------------------------------------------------------
    // 4) Decision matrix
    // ------------------------------------------------------------
    // A) Only arrays sent → if arrays valid, return arrays; else throw arrays’ errors
    if (topProvidedCount === 0 && arraysProvided) {
        if (!arraysAreValid) throw new Error(arrayErrors.join(" | "));
        return arrayResult;
    }

    // B) Only top-level sent → old behavior
    if (topProvidedCount > 0 && !arraysProvided) {
        if (topErrors) throw new Error(topErrors);
        return topResult;
    }

    // C) Both sent:
    //    - If top invalid but arrays valid → ignore bad top-level and still update arrays
    //    - If arrays invalid → throw arrays errors even if top is valid (you don’t want partial
    //      success when arrays are explicitly provided and invalid)
    //    - If both valid → merge both
    if (arraysProvided) {
        if (!arraysAreValid) throw new Error(arrayErrors.join(" | "));
        if (topErrors) {
            // top had problems, arrays are fine → proceed with arrays only
            return arrayResult;
        }
        // both valid
        return { ...topResult, ...arrayResult };
    }

    // D) Neither sent (no recognized fields)
    throw new Error("No valid fields provided for update.");
}

export {
    validateFormAndLaunchActions,
    validateValuesFromDataModelAndReturnOnlyValidOnes,
    convertStringDatesToDateObjects,
};
