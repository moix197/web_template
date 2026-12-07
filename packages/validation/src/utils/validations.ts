import { bulkValidate } from "./formSubmission";
import { getNestedValue, setNestedValue, zonedWallClockToUtc } from "@moix197/helpers";
import { sanitizeRichTextHtml } from "@moix197/helpers/src/sanitizeHtml";

interface validateFormAndLaunchActionsProps {
    state: any;
    validationValues: any;
    successCb: (state: any) => any;
    errorCb?: (errorObj: {
        err: boolean;
        message: string;
        title: string;
    }) => void;
    showErrorNotification?: boolean;
}

async function validateFormAndLaunchActions({
    state,
    validationValues,
    successCb,
    errorCb,
}: validateFormAndLaunchActionsProps): Promise<any> {
    const errResult: any = bulkValidate(state, validationValues);

    if (errResult?.length == 0 && successCb) {
        const response = await successCb(state);
        return response;
    }

    const errorObj = {
        err: true,
        message: buildErrorMessageFromArray(errResult),
        title: "Validation Error",
    };

    if (errorCb) {
        errorCb(errorObj);
    }

    return errorObj;
}

function buildErrorMessageFromArray(errResult: any[]) {
    let messageToShow = [];

    for (const item of errResult) {
        if (errResult[0].err) {
            messageToShow.push(`- ${item.name} ${item.result[0].message}\n`);
        }
    }

    return messageToShow.join("");
}

/*function validateValuesFromDataModelAndReturnOnlyValidOnes({
	configs,
	category,
	values,
	validFields,
	//valueType,
}) {
	if (!configs[category])
		throw new Error("Sorry, we cannot update this item at the time.");

	console.log("values", values);

	const validationValues = validFields.reduce((acc, item) => {
		acc[item.name] = item.validation;
		return acc;
	}, {} as Record<string, any>);

	const filteredValues = Object.keys(validationValues).reduce((acc, key) => {
		if (Object.hasOwn(validationValues, key)) {
			acc[key] = values[key];
		}
		return acc;
	}, {} as Record<string, any>);

	const errResult: any = bulkValidate(filteredValues, validationValues);

	if (errResult?.length > 0) {
		throw new Error(buildErrorMessageFromArray(errResult));
	}

	return filteredValues;
}*/

type FieldDef = {
    name: string;
    validation: string;
    required?: boolean; // Optional, defaults to true when undefined
    type?: string;
    options?: Array<string | { value: string; name?: unknown }> | string;
};

// Resolves a dynamic options source (e.g. "roles") to its allowed options.
// Return undefined when the source cannot be resolved: the field then keeps
// its previous behaviour (validated by its `validation` type only).
export type OptionsResolver = (
    source: string,
) => Array<string | { value: string; name?: unknown }> | undefined;

function resolveFieldOptions(
    options: FieldDef["options"],
    resolveOptions?: OptionsResolver,
): FieldDef["options"] {
    if (typeof options !== "string" || !resolveOptions) return options;
    return resolveOptions(options) ?? options;
}
type ArraySection = { name: string; values: FieldDef[]; hasSepareteActivationToggle?: boolean };
type FieldListSection = { name: string; values: FieldDef[]; hasSepareteActivationToggle?: boolean };
type FormsDef = {
    values?: FieldDef[];
    arrayList?: ArraySection[];
    fieldList?: FieldListSection[];
};

// Small helpers
function pickAllowed(obj: Record<string, any>, allowed: string[]) {
    const out: Record<string, any> = {};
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
    values: Record<string, any>,
    fieldDefs: FieldDef[],
): Record<string, any> {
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
    values: Record<string, any>,
    fieldDefs: FieldDef[],
    tenantTimezone?: string,
): Record<string, any> {
    const converted = { ...values };

    for (const field of fieldDefs) {
        // Check if field is a date field (either validation or type property)
        const isDateField =
            field.validation === "date" || (field as any).type === "date";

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
                        const [year, month, day] = value.split("-").map(Number);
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
    configs: Record<string, any>;
    category: string;
    values: Record<string, any>;
    validFields: FieldDef[] | undefined; // usually configs[category].forms[valueType].values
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

    const formDef: FormsDef | undefined = configs[category]?.forms?.[valueType];
    const allowIsActiveToggle =
        !!configs[category]?.forms?.[valueType]?.hasSepareteActivationToggle;
    const arrayList: ArraySection[] = formDef?.arrayList || [];
    const fieldList: FieldListSection[] = formDef?.fieldList || [];

    // Combine arrayList and fieldList for unified processing
    const allArraySections = [...arrayList, ...fieldList];

    const sectionByName = new Map<string, ArraySection>(
        allArraySections.map((s) => [s.name, s]),
    );

    // ------------------------------------------------------------
    // 1) Partition payload into: top-level candidates and array candidates
    // ------------------------------------------------------------
    const topFieldNames = [
        ...(Array.isArray(validFields) ? validFields.map((f) => f.name) : []),
        ...(allowIsActiveToggle ? ["isActive"] : []),
    ];

    const providedTop = pickAllowed(values, topFieldNames);
    const topProvidedCount = Object.keys(providedTop).length;

    const arrayCandidates: Record<string, any[]> = {};
    let arraysProvided = false;
    for (const [key, val] of Object.entries(values)) {
        const section = sectionByName.get(key);
        if (!section) continue;
        if (val === undefined) continue;
        if (!Array.isArray(val)) {
            // If they passed a non-array to an array section, we’ll validate and error below.
            arrayCandidates[key] = val as any;
            arraysProvided = true;
            continue;
        }
        arrayCandidates[key] = val as any[];
        arraysProvided = true;
    }

    // ------------------------------------------------------------
    // 2) Validate arrays (if provided)
    //    - allow only fields from section schema + _id + isActive
    //    - validate with section rules + objectId/boolean
    // ------------------------------------------------------------
    const arrayResult: Record<string, any[]> = {};
    const arrayErrors: string[] = [];

    if (arraysProvided) {
        for (const [key, itemsMaybe] of Object.entries(arrayCandidates)) {
            const section = sectionByName.get(key);
            if (!section) continue; // safety

            const items = Array.isArray(itemsMaybe) ? itemsMaybe : null;
            if (!items) {
                arrayErrors.push(`${key} must be an array.`);
                continue;
            }

            // Build validation map from schema
            const itemValidationMap = (section.values || []).reduce(
                (acc: Record<string, any>, f) => {
                    acc[f.name] = {
                        validation: f.validation,
                        required: f.required !== false, // Default to true if undefined
                        options: resolveFieldOptions(f.options, resolveOptions),
                        type: f.type,
                    };
                    return acc;
                },
                {} as Record<string, any>,
            );

            // enforce technical fields when present
            itemValidationMap["_id"] = {
                validation: "objectId",
                required: true,
            };
            if (section.hasSepareteActivationToggle) {
                itemValidationMap["isActive"] = {
                    validation: "boolean",
                    required: true,
                };
            }

            const allowedItemKeys = new Set(Object.keys(itemValidationMap));
            const cleaned: any[] = [];

            items.forEach((raw, idx) => {
                const it = raw ?? {};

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

                const errs =
                    bulkValidate(convertedItem, itemValidationMap) || [];
                if (errs.length > 0) {
                    const msg = buildErrorMessageFromArray(
                        errs.map((e: any) =>
                            e?.path
                                ? { ...e, path: `${key}[${idx}].${e.path}` }
                                : e,
                        ),
                    );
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
    let topResult: Record<string, any> = {};
    let topErrors: string | null = null;

    if (
        topProvidedCount > 0 &&
        Array.isArray(validFields) &&
        validFields.length > 0
    ) {
        // Only create validation rules for fields that are actually provided

        const validationMap = validFields
            .filter((f) => f.name in providedTop)
            .reduce(
                (acc, f) => {
                    acc[f.name] = {
                        validation: f.validation,
                        required: f.required !== false, // Default to true if undefined
                        options: resolveFieldOptions(f.options, resolveOptions),
                        type: f.type,
                    };
                    return acc;
                },
                {} as Record<string, any>,
            );

        if (allowIsActiveToggle && "isActive" in providedTop) {
            validationMap.isActive = { validation: "boolean", required: true }; // accept { isActive: true/false }
        }

        // Convert string dates to Date objects before validation
        const convertedTop = convertStringDatesToDateObjects(
            providedTop,
            validFields,
            tenantTimezone,
        );

        // Apply the same pattern as array validation - use pickAllowed to get unflattened structure
        // This ensures bulkValidate receives properly structured nested data
        const unflattenedData = pickAllowed(
            convertedTop,
            Object.keys(validationMap),
        );

        // Use the unflattened data with the validation map (same pattern as array validation)
        const errs = bulkValidate(unflattenedData, validationMap) || [];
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
