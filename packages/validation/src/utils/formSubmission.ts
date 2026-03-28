import {
    //validateWalletAddress,
    //validateMultiWalletAddress,
    validateNumbers,
    validatePlainTextNumber,
    validatePlainText,
    validateAmpleText,
    validateRichText,
    validateDate,
    validateDateIsCompleted,
    validateEmptyString,
    validatePrice,
    validateName,
    validateRelativeURL,
    validateEmail,
    validateApiCredential,
    validateFileObject,
    validateObjectId,
    validateMentionsArray,
    validateBoolean,
    createSelectValidator,
    createMultiSelectValidator,
} from "./formTyping";

import { checkDateIsAfterToday } from "./checkTimePassed";
import { getNestedValue } from "@moix197/helpers";

const SINGLE_SELECT_TYPES = new Set(["select", "searchableSelect"]);
const MULTI_SELECT_TYPES = new Set(["multiSearchableSelect"]);

interface ValidationResponse {
    err: boolean;
    message?: string;
}

const validationsPerField: any = {
    name: [validateEmptyString, validateName],
    logo: [validateEmptyString, validateAmpleText],
    accountName: [validateEmptyString, validateAmpleText],
    totalAmount: [validateEmptyString, validateNumbers],
    amount: [validateEmptyString, validateNumbers],
    integer: [validateEmptyString, validateNumbers],
    text: [validateEmptyString, validateAmpleText],
    richText: [validateRichText],
    textAllowEmptyString: [validateAmpleText],
    parts: [validateEmptyString, validateNumbers],
    number: [validateNumbers],
    letters: [validateEmptyString, validatePlainText],
    lettersAllowEmptyString: [validatePlainText],
    relativeURL: [validateRelativeURL],
    email: [validateEmptyString, validateEmail],
    date: [validateDate],
    launch: [
        validateEmptyString,
        validateDateIsCompleted,
        validateDate,
        validateDateIsAfterToday,
    ],
    end: [validateEmptyString, validateDate, validateDateIsAfterToday],
    paymentMethods: [],
    boolean: [validateBoolean],
    title: [validateEmptyString, validateAmpleText],
    //admins: [validateMultiWalletAddress],
    //walletsAry: [validateMultiWalletAddress],
    redeem: [validateRedemType],
    price: [validateEmptyString, validateNumbers],
    discount: [validateEmptyString, validateNumbers],
    target: [validateTargetData],
    tiers: [validateEmptyString],
    vault: [validateEmptyString],
    type: [validateEmptyString],
    vesting: [validateVesting],
    content: [validateEmptyString],
    //walletAddress: [validateEmptyString, validateWalletAddress],
    //tokenMintAddress: [validateEmptyString, validateWalletAddress],
    initialAmount: [validateEmptyString, validateNumbers],
    teamId: [validateEmptyString],
    vaultId: [validateEmptyString],
    objectId: [validateEmptyString, validateObjectId],
    availableAmount: [validateEmptyString, validateNumbers],
    toBuyAmount: [validateEmptyString, validateNumbers],
    lockedAmount: [validateEmptyString, validateNumbers],
    //participants: [validateEmptyString, validateMultiWalletAddress],
    status: [validateEmptyString, validateUserStatus],
    object: [validateSafeObject], // Secure object validation (NoSQL injection + prototype pollution prevention)
    apiCredential: [validateEmptyString, validateApiCredential], // Validates API keys/secrets with printable ASCII characters
    fileObject: [validateFileObject], // Validates file metadata objects (allows null for optional files)
    mentionsArray: [validateMentionsArray], // Validates mention arrays from rich text editor (allows empty/null)
};

/**
 * Checks if a value is considered "empty" for optional field validation
 *
 * Empty values:
 * - undefined (field not in payload)
 * - null (explicitly cleared)
 * - "" (empty string from inputs)
 * - [] (empty array from multi-select)
 *
 * @param value - The value to check
 * @returns true if value is empty, false otherwise
 */
function isValueEmpty(value: any): boolean {
    return (
        value === undefined ||
        value === null ||
        value === "" ||
        (Array.isArray(value) && value.length === 0)
    );
}

//TODO: I WANT TO ADD ZOD OR OTHER VALIDATION
// LIBRARY AS VALIDATION METHOD BUT
//  THERE'S OTHER PRIORITIES, LEAVING THIS HERE FOR WHEN THE
// TIME IS RIGHT
function bulkValidate(itemsObj: any, validationValues: any) {
    let errorsNow = [];

    // CRITICAL FIX: Iterate through validation rules, not data object keys
    // This ensures nested fields like "event.location.name" get validated
    for (let fieldName in validationValues) {
        // Extract the actual value using the field name (supports dot notation)
        const value = getNestedValue(itemsObj, fieldName);

        // Validate the field
        let result = validate(fieldName, value, itemsObj, validationValues);
        if (result.err) {
            errorsNow.push(result);
        }
    }

    return errorsNow;
}

function validate(key: any, value: any, items: any, validationValues: any) {
    let obj: { err: boolean; name: string; result: ValidationResponse[] } = {
        err: false,
        name: key,
        result: [],
    };

    // Check if validation metadata exists for this field
    const validationMeta = validationValues[key];
    if (!validationMeta) {
        // SECURITY CHECK: Determine if this is a parent object of nested fields
        const isParentOfNestedFields = Object.keys(validationValues).some(
            (fieldName) => fieldName.startsWith(key + ".")
        );

        if (isParentOfNestedFields) {
            // This is a parent object (e.g., "event") that contains nested fields (e.g., "event.location.name")
            // Parent validation is handled by its children, so skip validation

            return obj; // Return with err: false since this is legitimately handled by children
        } else {
            // This field has no validation rules and is not a parent of nested fields
            // This could be a security risk - all fields should have validation
            console.error(
                `SECURITY WARNING: Field "${key}" has no validation rules and is not a parent of nested fields`
            );
            obj.err = true;
            obj.result.push({
                err: true,
                message: `Field "${key}" is missing validation rules and is not a nested parent object`,
            });
            return obj;
        }
    }

    // Extract validation type and required flag
    // Support both old format (string) and new format (object) for backward compatibility
    const validationType =
        typeof validationMeta === "string"
            ? validationMeta
            : validationMeta.validation;
    const isRequired =
        typeof validationMeta === "string"
            ? true // Old format defaults to required
            : validationMeta.required !== false; // New format: default to true if undefined

    // CRITICAL FIX: Skip validation for optional fields with empty values
    // When required: false AND value is empty → allow the field (no validation)
    // When required: false AND value is PROVIDED → run validation normally
    // When required: true → always validate (preserves current behavior)
    if (!isRequired && isValueEmpty(value)) {
        return { err: false, name: key, result: [] };
    }

    // Get validation functions — dynamic for select-like types, static for everything else
    const fieldType = validationMeta.type;
    const hasStaticOptions = Array.isArray(validationMeta.options);

    let validationFunctions: Function[];

    if (SINGLE_SELECT_TYPES.has(fieldType) && hasStaticOptions) {
        // Static options (single value) — validate against whitelist
        const selectValidator = createSelectValidator(validationMeta.options);
        validationFunctions = [validateEmptyString, selectValidator];
    } else if (MULTI_SELECT_TYPES.has(fieldType) && hasStaticOptions) {
        // Static options (multi value) — validate each element against whitelist
        const multiSelectValidator = createMultiSelectValidator(validationMeta.options);
        validationFunctions = [multiSelectValidator];
    } else if ((SINGLE_SELECT_TYPES.has(fieldType) || MULTI_SELECT_TYPES.has(fieldType)) && !hasStaticOptions) {
        // String options (DB references like "contacts") — skip select validation, fall through to text
        validationFunctions = validationsPerField[validationType] || [];
    } else {
        validationFunctions = validationsPerField[validationType] || [];
    }

    if (validationFunctions.length === 0) {
        console.error(
            `SECURITY WARNING: No validation functions found for validation type: ${validationType}`
        );
        // CRITICAL SECURITY FIX: Never return { err: false } for unvalidated fields
        // This was a major security flaw - returning obj with err: false meant "validation passed"
        // when the field was never actually validated
        obj.err = true;
        obj.result.push({
            err: true,
            message: `Missing validation rules for type "${validationType}"`,
        });
        return obj;
    }

    // Execute validation functions
    for (const itemFunc of validationFunctions) {
        if (!itemFunc) continue;
        let response: any = itemFunc(value, items);
        if (response?.err) {
            obj.err = true;
            obj.result.push(response);
        }
    }

    return obj;
}

function validateSaleType(value: any) {
    let error = true;
    let airdropValues = ["regular", "presale"];

    if (airdropValues.includes(value.value)) {
        return {
            err: false,
        };
    }

    return {
        err: error,
        message: "Please check the sale type",
    };
}

function validatePriceData(value: any) {
    let error = true;

    if (value.value == "market") {
        if (
            validateEmptyString(value.extra).err == false &&
            validatePrice(value.extra).err == false
        ) {
            return {
                err: false,
            };
        }
    } else if (value.value != "fixed") {
        return {
            err: true,
            message: 'The price value should be "market" or "fixed',
        };
    }

    if (
        validateEmptyString(value.amount).err == false &&
        validatePrice(value.amount).err == false
    ) {
        return {
            err: false,
        };
    }

    return {
        err: error,
        message: "Please check your price strategy",
    };
}

function validateTargetData(value: any) {
    let error = true;

    if (value.value == "private" || value.value == "open") {
        return {
            err: false,
        };
    }

    return {
        err: error,
        message: "Please check your sale target",
    };
}

function validateRedemType(value: any) {
    let error = true;
    let airdropValues = ["airdrop", "claim", "claimableAirdrop"];

    if (airdropValues.includes(value.value)) {
        return {
            err: false,
        };
    }

    return {
        err: error,
        message: "Please check how your user get the funds",
    };
}

function validateVesting(value: any, items: any) {
    if (value.value == false) {
        return {
            err: false,
        };
    }

    if (
        validateEmptyString(value.parts).err ||
        validateNumbers(value.parts).err
    ) {
        return {
            err: true,
            message: "Please check the vesting parts",
        };
    }

    if (
        validateEmptyString(value.interval).err ||
        validateNumbers(value.interval).err
    ) {
        return {
            err: true,
            message: "Please check the vesting interval",
        };
    }

    if (
        validateEmptyString(value.nextDate).err ||
        validateDate(value.nextDate).err ||
        validateDateIsCompleted(value.nextDate).err ||
        validateDateIsAfterToday(value.nextDate).err
    ) {
        return {
            err: true,
            message: "Please check the vesting date",
        };
    }

    return {
        err: false,
        message: "Please check your vesting strategy",
    };
}

function validateDateIsAfterToday(value: any) {
    let result = checkDateIsAfterToday(value);
    if (result) {
        return {
            err: false,
        };
    }

    return {
        err: true,
        message:
            "the date cannot be set prior to today, please update and try again",
    };
}

function validateUserStatus(value: any) {
    let statusValues = ["active", "inactive", "hold", "revision"];
    if (statusValues.indexOf(value) != -1) {
        return {
            err: false,
        };
    }

    return {
        err: true,
        message: "Invalid status value, please check and try again",
    };
}

/**
 * Validates that an object is safe to store in the database
 * Prevents: NoSQL injection, prototype pollution, DoS attacks
 *
 * @param value - The value to validate
 * @param maxDepth - Maximum nesting depth (default: 3)
 * @param currentDepth - Current recursion depth (internal use)
 * @param allowedKeys - Optional whitelist of allowed keys (future enhancement)
 */
function validateSafeObject(
    value: any,
    maxDepth = 3,
    currentDepth = 0,
    allowedKeys?: string[]
): ValidationResponse {
    // Check recursion depth limit
    if (currentDepth > maxDepth) {
        return {
            err: true,
            message: "Object nesting too deep (max 3 levels)",
        };
    }

    // Ensure value is actually an object (not null, not array)
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return {
            err: true,
            message: "Value must be an object (not array, null, or primitive)",
        };
    }

    // Validate each key-value pair
    for (const [key, val] of Object.entries(value)) {
        // SECURITY: Block MongoDB operators (NoSQL injection prevention)
        // Examples: $ne, $gt, $where, $regex, etc.
        if (key.startsWith("$")) {
            return {
                err: true,
                message: `Invalid key "${key}": MongoDB operators not allowed`,
            };
        }

        // SECURITY: Block dangerous internal properties
        // Examples: __proto__, __defineGetter__, etc.
        if (key.startsWith("__")) {
            return {
                err: true,
                message: `Invalid key "${key}": Double-underscore keys not allowed`,
            };
        }

        // SECURITY: Explicit prototype pollution check
        const dangerousKeys = ["__proto__", "constructor", "prototype"];
        if (dangerousKeys.includes(key)) {
            return {
                err: true,
                message: `Invalid key "${key}": Prototype pollution attempt blocked`,
            };
        }

        // OPTIONAL: Whitelist validation (future enhancement)
        // Can be used to only allow specific filter field names
        if (allowedKeys && !allowedKeys.includes(key)) {
            return {
                err: true,
                message: `Key "${key}" not in allowed list`,
            };
        }

        const valType = typeof val;

        // Allow safe primitive types
        if (
            valType === "string" ||
            valType === "number" ||
            valType === "boolean" ||
            val === null
        ) {
            continue;
        }

        // Allow nested objects (recursively validate)
        if (valType === "object" && !Array.isArray(val)) {
            const nestedResult = validateSafeObject(
                val,
                maxDepth,
                currentDepth + 1,
                allowedKeys
            );
            if (nestedResult.err) {
                return nestedResult;
            }
            continue;
        }

        // Reject everything else (arrays, functions, symbols, undefined, etc.)
        return {
            err: true,
            message: `Invalid value type "${valType}" for key "${key}" (only primitives and nested objects allowed)`,
        };
    }

    // Final checks: size limit and JSON serializability
    try {
        const jsonString = JSON.stringify(value);

        // Prevent DoS attacks with huge objects
        if (jsonString.length > 10000) {
            return {
                err: true,
                message: "Object too large (max 10KB)",
            };
        }

        // Ensure object can be parsed back (catches edge cases)
        JSON.parse(jsonString);
    } catch (e) {
        return {
            err: true,
            message: "Object cannot be serialized to JSON",
        };
    }

    return {
        err: false,
    };
}

export { validate, bulkValidate, validationsPerField };
