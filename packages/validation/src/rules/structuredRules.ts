import { isRecord as isObjectLike } from "@moix197/helpers/src/configHelpers/readFormFields";
import type { ValidationRuleName } from "@moix197/helpers";
import {
    isAllowedFileUrl,
    validateDate,
    validateMentionsArray,
    validateRichText,
} from "../utils/formTyping";
import { fileStorageUrlPrefixes } from "./fileStorageUrl";
import type { RuleContext } from "./ruleContext";
import {
    chainRule,
    type FieldValidator,
    type RuleSchema,
    type RuleSchemaFactory,
    type ValidationResponse,
} from "./ruleSchema";
import { validateSafeObject } from "./safeObject";

/** Per-field params of an `object` rule (`FieldValidationRule.maxDepth` / `allowArrays`). */
export interface ObjectRuleParams {
    maxDepth?: number;
    allowArrays?: boolean;
}

/**
 * `object` with per-field limits. `undefined` params fall back to the legacy defaults
 * (depth 3, no arrays); first error only, key/depth-interpolated messages.
 */
export function objectRule({ maxDepth, allowArrays }: ObjectRuleParams): RuleSchema {
    return chainRule([(value) => validateSafeObject(value, maxDepth, 0, undefined, allowArrays)]);
}

const fail = (message: string): ValidationResponse => ({ err: true, message });

// Literal port of `validateFileObject` (formTyping.ts): same checks, order and messages, first
// error only. The URL allowlist prefixes come from `ctx.env()` at parse time, not `process.env`.
function checkFileIdentity(value: Record<string, unknown>, ctx: RuleContext): ValidationResponse | null {
    if (!value.fileId || !value.name || !value.url) {
        return fail("File object must have fileId, name, and url");
    }
    if (typeof value.fileId !== "string" || value.fileId.length === 0) {
        return fail("File ID must be a non-empty string");
    }
    if (typeof value.name !== "string") return fail("File name must be a string");
    if (/<|>|`|&|\||;/.test(value.name)) return fail("File name contains invalid characters");
    if (typeof value.url !== "string" || value.url.length === 0) {
        return fail("File URL must be a non-empty string");
    }
    if (!isAllowedFileUrl(value.url, fileStorageUrlPrefixes(ctx.env()))) {
        return fail("File URL must point to the configured file storage");
    }
    return null;
}

function checkFileOptionalFields(value: Record<string, unknown>): ValidationResponse | null {
    if (value.mimeType !== undefined && typeof value.mimeType !== "string") {
        return fail("MIME type must be a string");
    }
    if (value.size !== undefined && typeof value.size !== "number") {
        return fail("File size must be a number");
    }
    if (value.uploadedAt !== undefined && validateDate(value.uploadedAt).err) {
        return fail("Invalid uploadedAt date");
    }
    return null;
}

function fileObjectValidator(ctx: RuleContext): FieldValidator {
    return (value) => {
        if (value === null || value === undefined) return { err: false };
        if (!isObjectLike(value) || Array.isArray(value)) {
            return fail("File must be an object or null");
        }
        return checkFileIdentity(value, ctx) ?? checkFileOptionalFields(value) ?? { err: false };
    };
}

const defaultObjectRule = objectRule({});
const mentionsArrayRule = chainRule([validateMentionsArray]);
// Validation only: richText sanitising stays a server-path step after a successful parse.
const richTextRule = chainRule([validateRichText]);

export const structuredRules = {
    object: () => defaultObjectRule,
    fileObject: (ctx) => chainRule([fileObjectValidator(ctx)]),
    mentionsArray: () => mentionsArrayRule,
    richText: () => richTextRule,
} satisfies Partial<Record<ValidationRuleName, RuleSchemaFactory>>;
