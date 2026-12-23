import type { ValidationRuleName } from "@moix197/helpers";
import {
    validateDate,
    validateDateIsCompleted,
    validateEmptyString,
    validateNumbers,
} from "../utils/formTyping";
import { isAfterNow } from "./dateRules";
import type { RuleContext } from "./ruleContext";
import {
    chainRule,
    type FieldValidator,
    type RuleSchemaFactory,
    type ValidationResponse,
} from "./ruleSchema";

const fail = (message: string): ValidationResponse => ({ err: true, message });
const OK: ValidationResponse = { err: false };

// Literal ports of `validateTargetData` / `validateRedemType` / `validateVesting`
// (formSubmission.ts, kept there as the parity oracle). Property reads on null/undefined throw
// a TypeError, exactly as before.
const validateTarget: FieldValidator = (value) => {
    const { value: target } = value as { value?: unknown };
    return target == "private" || target == "open" ? OK : fail("Please check your sale target");
};

const REDEEM_VALUES = ["airdrop", "claim", "claimableAirdrop"];

const validateRedeem: FieldValidator = (value) => {
    const { value: redeem } = value as { value?: unknown };
    return REDEEM_VALUES.some((v) => v === redeem)
        ? OK
        : fail("Please check how your user get the funds");
};

interface VestingPayload {
    value?: unknown;
    parts?: unknown;
    interval?: unknown;
    nextDate?: unknown;
}

// The `as string` casts below are unchecked on purpose: the legacy leaves are typed `string`
// but receive any payload value, and their behaviour on non-strings is kept as it was.
const isInvalidAmount = (value: unknown) =>
    validateEmptyString(value as string).err || validateNumbers(value as string).err;

function isInvalidNextDate(value: unknown, ctx: RuleContext): boolean {
    return (
        validateEmptyString(value as string).err ||
        validateDate(value).err ||
        validateDateIsCompleted(value as string).err ||
        isAfterNow(ctx)(value).err
    );
}

// `nextDate` can never pass (length 8 vs ISO length 10) so an active vesting always fails.
function validateVesting(ctx: RuleContext): FieldValidator {
    return (payload) => {
        // Unchecked: a null/undefined payload throws on the property read, as before; fields are validated below.
        const vesting = payload as VestingPayload;
        if (vesting.value == false) return OK;
        if (isInvalidAmount(vesting.parts)) return fail("Please check the vesting parts");
        if (isInvalidAmount(vesting.interval)) return fail("Please check the vesting interval");
        if (isInvalidNextDate(vesting.nextDate, ctx)) return fail("Please check the vesting date");
        return OK;
    };
}

const targetRule = chainRule([validateTarget]);
const redeemRule = chainRule([validateRedeem]);

export const legacyRules = {
    target: () => targetRule,
    redeem: () => redeemRule,
    vesting: (ctx) => chainRule([validateVesting(ctx)]),
    // Empty chain: always fails closed as "missing rules" (the engine emits the message).
    paymentMethods: null,
} satisfies Partial<Record<ValidationRuleName, RuleSchemaFactory | null>>;
