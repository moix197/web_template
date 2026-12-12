import type { ValidatedFieldOption, ValidationRuleName } from "@moix197/helpers";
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
} from "./formTyping";

import { validateUserStatus } from "../rules/validateUserStatus";
import { checkDateIsAfterToday } from "./checkTimePassed";
import { getNestedValue } from "@moix197/helpers";
import type { FieldValidator, ValidationResponse } from "../rules/ruleSchema";
import { validateSafeObject } from "../rules/safeObject";
import { runRuleSchema } from "../rules/issuesToResult";
import { fieldRuleSchema } from "../rules/fieldRule";
import { defaultRuleContext } from "../rules/ruleContext";

type SelectOption = ValidatedFieldOption;

/** Per-field validation rule. A bare string is the legacy (always required) format. */
export interface FieldValidationRule {
    /** Absent on a radio (fixed in the update form): reported as missing rules. */
    validation?: string;
    required?: boolean;
    type?: string;
    options?: readonly SelectOption[] | string;
    /** `object` rules only: max nesting depth below the root (default 3). */
    maxDepth?: number;
    /** `object` rules only: allow arrays of safe values (default false). */
    allowArrays?: boolean;
}

export type ValidationRules = Record<string, string | FieldValidationRule>;

/** Result of validating a single field. */
export interface FieldValidationError {
    err: boolean;
    name: string;
    result: ValidationResponse[];
}

/**
 * Legacy rule table. The engine no longer reads it: rules run from the Zod registry
 * (`rules/registry.ts`). Kept exported for API compatibility and as the parity oracle.
 * Keys must be exactly the shared `ValidationRuleName`s.
 *
 * @deprecated Use the rule registry (`getRuleSchema`); this table will be removed in a follow-up.
 */
const validationsPerField: Record<string, FieldValidator[]> = {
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
    object: [(value) => validateSafeObject(value)], // Secure object validation (NoSQL injection + prototype pollution prevention)
    apiCredential: [validateEmptyString, validateApiCredential], // Validates API keys/secrets with printable ASCII characters
    fileObject: [validateFileObject], // Validates file metadata objects (allows null for optional files)
    mentionsArray: [validateMentionsArray], // Validates mention arrays from rich text editor (allows empty/null)
} satisfies Record<ValidationRuleName, FieldValidator[]>;

function bulkValidate(
    itemsObj: unknown,
    validationValues: ValidationRules,
): FieldValidationError[] {
    const errorsNow: FieldValidationError[] = [];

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

function validate(
    key: string,
    value: unknown,
    items: unknown,
    validationValues: ValidationRules,
): FieldValidationError {
    const obj: FieldValidationError = {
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

    // Old format (bare string) = always-required rule; the shared field rule does the rest
    // (optional + empty skips, `object` limits, select overlay, registry, fail closed).
    const rule: FieldValidationRule =
        typeof validationMeta === "string" ? { validation: validationMeta, required: true } : validationMeta;
    const result = runRuleSchema(fieldRuleSchema(rule, defaultRuleContext), value);
    return { err: result.length > 0, name: key, result };
}

function validateTargetData(value: { value?: unknown }) {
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

function validateRedemType(value: { value?: unknown }) {
    let error = true;
    let airdropValues = ["airdrop", "claim", "claimableAirdrop"];

    if (airdropValues.some((v) => v === value.value)) {
        return {
            err: false,
        };
    }

    return {
        err: error,
        message: "Please check how your user get the funds",
    };
}

interface VestingPayload {
    value?: unknown;
    parts: string;
    interval: string;
    nextDate: string;
}

function validateVesting(value: VestingPayload) {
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

function validateDateIsAfterToday(value: string) {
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

export { validate, bulkValidate, validationsPerField, validateSafeObject };
