import type { ValidationRuleName } from "@moix197/helpers";
import {
    validateApiCredential,
    validateEmail,
    validateEmptyString,
    validateName,
    validateObjectId,
    validatePlainText,
    validateRelativeURL,
} from "../utils/formTyping";
import { validateUserStatus } from "./validateUserStatus";
import { chainRule, type RuleSchemaFactory } from "./ruleSchema";

// Identifier and contact rules. Built once; the same chains as `validationsPerField`.
// Leaf validators are reused so regexes, messages and TypeErrors on non-strings stay identical
// (custom email regex, not `z.email()`; ObjectId = 24 hex or falsy).
const name = chainRule([validateEmptyString, validateName]);
const letters = chainRule([validateEmptyString, validatePlainText]);
const lettersAllowEmptyString = chainRule([validatePlainText]);
const relativeURL = chainRule([validateRelativeURL]);
const email = chainRule([validateEmptyString, validateEmail]);
const objectId = chainRule([validateEmptyString, validateObjectId]);
const status = chainRule([validateEmptyString, validateUserStatus]);
const apiCredential = chainRule([validateEmptyString, validateApiCredential]);

export const identifierRules = {
    name: () => name,
    letters: () => letters,
    lettersAllowEmptyString: () => lettersAllowEmptyString,
    relativeURL: () => relativeURL,
    email: () => email,
    objectId: () => objectId,
    status: () => status,
    apiCredential: () => apiCredential,
} satisfies Partial<Record<ValidationRuleName, RuleSchemaFactory>>;
