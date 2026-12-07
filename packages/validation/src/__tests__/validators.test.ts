import { describe, it, expect } from "vitest";
import {
    validateNumbers,
    validateEmail,
    validateDate,
    validateObjectId,
    validateEmptyString,
    validateAmpleText,
    validateRichText,
    validateMentionsArray,
} from "../utils/formTyping";
import { validationsPerField } from "../utils/formSubmission";

/** Simulates a nullish value reaching a typed validator from untyped JS. */
function untypedInput(value: unknown): string {
    return value as string;
}

// validateSafeObject is registered in validationsPerField, extract it
const validateSafeObject = validationsPerField.object[0];

// ─── validateSafeObject (Security Critical) ──────────────────────────

describe("validateSafeObject", () => {
    it("accepts valid flat object", () => {
        const result = validateSafeObject({ name: "Alice", age: 30 });
        expect(result.err).toBe(false);
    });

    it("accepts valid nested object", () => {
        const result = validateSafeObject({ user: { name: "Bob", active: true } });
        expect(result.err).toBe(false);
    });

    it("accepts primitive values (string, number, boolean, null)", () => {
        const result = validateSafeObject({
            s: "text",
            n: 42,
            b: true,
            nil: null,
        });
        expect(result.err).toBe(false);
    });

    it("blocks MongoDB $ operators", () => {
        const result = validateSafeObject({ $ne: 1 });
        expect(result.err).toBe(true);
        expect(result.message).toContain("MongoDB operators");
    });

    it("blocks $gt operator in nested object", () => {
        const result = validateSafeObject({ password: { $gt: "" } });
        expect(result.err).toBe(true);
    });

    it("blocks __proto__ (prototype pollution)", () => {
        const obj = Object.create(null);
        obj["__proto__"] = {};
        const result = validateSafeObject(obj);
        expect(result.err).toBe(true);
        expect(result.message).toContain("Double-underscore");
    });

    it("blocks constructor key", () => {
        const obj = Object.create(null);
        obj["constructor"] = {};
        const result = validateSafeObject(obj);
        expect(result.err).toBe(true);
        expect(result.message).toContain("Prototype pollution");
    });

    it("blocks prototype key", () => {
        const obj = Object.create(null);
        obj["prototype"] = {};
        const result = validateSafeObject(obj);
        expect(result.err).toBe(true);
    });

    it("blocks double-underscore keys", () => {
        const obj = Object.create(null);
        obj["__defineGetter__"] = "test";
        const result = validateSafeObject(obj);
        expect(result.err).toBe(true);
    });

    it("rejects excessive nesting depth (>3)", () => {
        const deep = { a: { b: { c: { d: { e: 1 } } } } };
        const result = validateSafeObject(deep);
        expect(result.err).toBe(true);
        expect(result.message).toContain("nesting too deep");
    });

    it("accepts exactly 3 levels of nesting", () => {
        const ok = { a: { b: { c: 1 } } };
        const result = validateSafeObject(ok);
        expect(result.err).toBe(false);
    });

    it("rejects object larger than 10KB", () => {
        const big: Record<string, string> = {};
        for (let i = 0; i < 500; i++) {
            big[`key${i}`] = "x".repeat(30);
        }
        const result = validateSafeObject(big);
        expect(result.err).toBe(true);
        expect(result.message).toContain("too large");
    });

    it("rejects arrays as values", () => {
        const result = validateSafeObject({ tags: ["a", "b"] });
        expect(result.err).toBe(true);
        expect(result.message).toContain("Invalid value type");
    });

    it("rejects functions as values", () => {
        const result = validateSafeObject({ fn: () => {} });
        expect(result.err).toBe(true);
    });

    it("rejects null input", () => {
        const result = validateSafeObject(null);
        expect(result.err).toBe(true);
    });

    it("rejects array input", () => {
        const result = validateSafeObject([1, 2, 3]);
        expect(result.err).toBe(true);
    });

    it("enforces allowedKeys whitelist", () => {
        const result = validateSafeObject(
            { name: "ok", hack: "bad" },
            3,
            0,
            ["name"]
        );
        expect(result.err).toBe(true);
        expect(result.message).toContain("not in allowed list");
    });
});

// ─── validateNumbers ─────────────────────────────────────────────────

describe("validateNumbers", () => {
    it("accepts integers", () => {
        expect(validateNumbers("19").err).toBe(false);
    });

    it("accepts decimals", () => {
        expect(validateNumbers("19.99").err).toBe(false);
    });

    it("accepts leading decimal", () => {
        expect(validateNumbers(".99").err).toBe(false);
    });

    it("accepts empty string", () => {
        expect(validateNumbers("").err).toBe(false);
    });

    it("rejects double decimals", () => {
        expect(validateNumbers("19..99").err).toBe(true);
    });

    it("rejects letters", () => {
        expect(validateNumbers("abc").err).toBe(true);
    });

    it("rejects lone decimal point", () => {
        expect(validateNumbers(".").err).toBe(true);
    });

    it("rejects mixed text and numbers", () => {
        expect(validateNumbers("12abc").err).toBe(true);
    });
});

// ─── validateEmail ───────────────────────────────────────────────────

describe("validateEmail", () => {
    it("accepts valid email", () => {
        expect(validateEmail("user@domain.com").err).toBe(false);
    });

    it("accepts email with tag", () => {
        expect(validateEmail("user+tag@domain.com").err).toBe(false);
    });

    it("accepts multi-part domain", () => {
        expect(validateEmail("user@domain.com.ar").err).toBe(false);
    });

    it("rejects missing @", () => {
        expect(validateEmail("userdomain.com").err).toBe(true);
    });

    it("rejects missing local part", () => {
        expect(validateEmail("@domain.com").err).toBe(true);
    });

    it("rejects missing domain", () => {
        expect(validateEmail("user@").err).toBe(true);
    });

    it("rejects missing TLD", () => {
        expect(validateEmail("user@domain").err).toBe(true);
    });
});

// ─── validateDate ────────────────────────────────────────────────────

describe("validateDate", () => {
    it("accepts valid Date object", () => {
        expect(validateDate(new Date("2025-01-15")).err).toBe(false);
    });

    it("accepts ISO date string", () => {
        expect(validateDate("2025-01-15").err).toBe(false);
    });

    it("rejects empty string (date is required)", () => {
        expect(validateDate("").err).toBe(true);
    });

    it("rejects null", () => {
        expect(validateDate(null).err).toBe(true);
    });

    it("rejects undefined", () => {
        expect(validateDate(undefined).err).toBe(true);
    });

    it("rejects invalid Date object", () => {
        expect(validateDate(new Date("invalid")).err).toBe(true);
    });

    it("rejects non-ISO date string format", () => {
        expect(validateDate("not-a-date").err).toBe(true);
    });

    it("rejects non-date types", () => {
        expect(validateDate(12345).err).toBe(true);
    });
});

// ─── validateObjectId ────────────────────────────────────────────────

describe("validateObjectId", () => {
    it("accepts valid 24-char hex string", () => {
        expect(validateObjectId("507f1f77bcf86cd799439011").err).toBe(false);
    });

    it("accepts empty/null (MongoDB auto-generates)", () => {
        expect(validateObjectId("").err).toBe(false);
        expect(validateObjectId(untypedInput(null)).err).toBe(false);
        expect(validateObjectId(untypedInput(undefined)).err).toBe(false);
    });

    it("rejects wrong length", () => {
        expect(validateObjectId("507f1f77bcf8").err).toBe(true);
    });

    it("rejects non-hex characters", () => {
        expect(validateObjectId("507f1f77bcf86cd79943ZZZZ").err).toBe(true);
    });

    it("accepts uppercase hex", () => {
        expect(validateObjectId("507F1F77BCF86CD799439011").err).toBe(false);
    });
});

// ─── validateMentionsArray ───────────────────────────────────────────

describe("validateMentionsArray", () => {
    const validMention = {
        subjectId: "507f1f77bcf86cd799439011",
        display: { name: "Alice", email: "alice@test.com" },
    };

    it("accepts null/undefined", () => {
        expect(validateMentionsArray(null).err).toBe(false);
        expect(validateMentionsArray(undefined).err).toBe(false);
    });

    it("accepts empty array", () => {
        expect(validateMentionsArray([]).err).toBe(false);
    });

    it("accepts valid mention array", () => {
        expect(validateMentionsArray([validMention]).err).toBe(false);
    });

    it("rejects non-array", () => {
        expect(validateMentionsArray("not-array").err).toBe(true);
    });

    it("rejects mention without subjectId", () => {
        const result = validateMentionsArray([
            { display: { name: "A", email: "a@b.com" } },
        ]);
        expect(result.err).toBe(true);
    });

    it("rejects XSS in display name", () => {
        const result = validateMentionsArray([
            {
                subjectId: "507f1f77bcf86cd799439011",
                display: { name: "<script>alert(1)</script>", email: "a@b.com" },
            },
        ]);
        expect(result.err).toBe(true);
    });

    it("rejects invalid email in display", () => {
        const result = validateMentionsArray([
            {
                subjectId: "507f1f77bcf86cd799439011",
                display: { name: "Alice", email: "not-an-email" },
            },
        ]);
        expect(result.err).toBe(true);
    });

    it("rejects missing display object", () => {
        const result = validateMentionsArray([
            { subjectId: "507f1f77bcf86cd799439011" },
        ]);
        expect(result.err).toBe(true);
    });
});

// ─── validateEmptyString ─────────────────────────────────────────────

describe("validateEmptyString", () => {
    it("rejects empty string", () => {
        expect(validateEmptyString("").err).toBe(true);
    });

    it("accepts non-empty string", () => {
        expect(validateEmptyString("hello").err).toBe(false);
    });

    it("accepts '0' (not empty)", () => {
        expect(validateEmptyString("0").err).toBe(false);
    });
});

// ─── validateAmpleText ───────────────────────────────────────────────

describe("validateAmpleText", () => {
    it("accepts normal text", () => {
        expect(validateAmpleText("Hello world 123!").err).toBe(false);
    });

    it("accepts empty string", () => {
        expect(validateAmpleText("").err).toBe(false);
    });

    it("rejects HTML tags (<>)", () => {
        expect(validateAmpleText("<script>").err).toBe(true);
    });

    it("rejects backticks", () => {
        expect(validateAmpleText("hello `world`").err).toBe(true);
    });
});

// ─── validateRichText ────────────────────────────────────────────────

describe("validateRichText", () => {
    it("accepts empty string", () => {
        expect(validateRichText("").err).toBe(false);
    });

    it("accepts safe HTML", () => {
        expect(validateRichText("<p>Hello <strong>world</strong></p>").err).toBe(
            false
        );
    });

    it("rejects script tags", () => {
        expect(validateRichText('<script>alert("xss")</script>').err).toBe(true);
    });

    it("rejects iframe tags", () => {
        expect(validateRichText('<iframe src="evil.com"></iframe>').err).toBe(
            true
        );
    });

    it("rejects onclick attributes", () => {
        expect(validateRichText('<div onclick="alert(1)">hi</div>').err).toBe(
            true
        );
    });

    it("rejects backticks", () => {
        expect(validateRichText("hello `code`").err).toBe(true);
    });
});
