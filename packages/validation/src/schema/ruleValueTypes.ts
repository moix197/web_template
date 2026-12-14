import type { ValidationRuleName } from "@moix197/helpers";

/** A number as a form sends it: a JS number or its string form (`"19.99"`). */
type NumericInput = number | `${number}`;

/** A date as a form sends it; the server path converts strings to `Date` before validating. */
type DateInput = Date | string;

/** What the `boolean` rule accepts. */
type BooleanInput = boolean | "true" | "false";

/** File metadata checked by the `fileObject` rule (`null` clears the file). */
interface FileObjectValue {
    readonly fileId: string;
    readonly name: string;
    readonly url: string;
    readonly mimeType?: string;
    readonly size?: number;
    readonly uploadedAt?: DateInput;
}

/** One rich-text mention checked by the `mentionsArray` rule. */
interface MentionValue {
    readonly subjectId: string;
    /** No email: it is resolved by subjectId server-side, never stored with the mention. */
    readonly display: { readonly name: string };
}

/**
 * The value type each rule is meant to accept (D9), used by `InferCategoryValues`.
 *
 * These are the intended types. Several rules accept more at runtime, kept for
 * parity with the legacy engine (D1): `text` and `name` pass numbers and
 * `undefined`, the numeric rules pass `undefined`, `objectId` passes empty
 * values. Making the runtime match these types is a follow-up.
 */
export interface RuleValueTypes {
    name: string;
    logo: string;
    accountName: string;
    totalAmount: NumericInput;
    amount: NumericInput;
    integer: NumericInput;
    text: string;
    richText: string;
    textAllowEmptyString: string;
    parts: NumericInput;
    number: NumericInput;
    letters: string;
    lettersAllowEmptyString: string;
    relativeURL: string;
    email: string;
    date: DateInput;
    launch: DateInput;
    end: DateInput;
    /** Always fails today (empty rule chain). */
    paymentMethods: never;
    boolean: BooleanInput;
    title: string;
    redeem: { readonly value: "airdrop" | "claim" | "claimableAirdrop" };
    price: NumericInput;
    discount: NumericInput;
    target: { readonly value: "private" | "open" };
    tiers: string;
    vault: string;
    type: string;
    vesting: {
        readonly value: BooleanInput;
        readonly parts?: string;
        readonly interval?: string;
        readonly nextDate?: string;
    };
    content: string;
    initialAmount: NumericInput;
    teamId: string;
    vaultId: string;
    objectId: string;
    availableAmount: NumericInput;
    toBuyAmount: NumericInput;
    lockedAmount: NumericInput;
    status: "active" | "inactive" | "hold" | "revision";
    object: Record<string, unknown>;
    apiCredential: string;
    fileObject: FileObjectValue | null;
    mentionsArray: readonly MentionValue[] | null;
}

type AssertTrue<T extends true> = T;

/** Compile-time check: `RuleValueTypes` has exactly one key per `ValidationRuleName`. */
export type RuleValueTypesAreComplete = AssertTrue<
    [Exclude<ValidationRuleName, keyof RuleValueTypes> | Exclude<keyof RuleValueTypes, ValidationRuleName>] extends [never]
        ? true
        : false
>;
