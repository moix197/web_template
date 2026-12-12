import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { validate, validateSafeObject } from "../../utils/formSubmission";
import { getRuleSchema } from "../../rules/registry";
import { runRuleSchema } from "../../rules/issuesToResult";
import { objectRule } from "../../rules/structuredRules";
import { defaultRuleContext, type RuleContext } from "../../rules/ruleContext";
import { expectLegacy, expectZod } from "./parityHarness";
import {
    FILE_NOT_STORAGE,
    STRUCTURED_RULES,
    fileObjectOf,
    objectParamsRows,
    structuredRuleTables,
} from "./structuredRules.table";

const SUPABASE = "https://proj.supabase.co";
const STORAGE_URL = `${SUPABASE}/storage/v1/object/public/files/a.pdf`;

// No storage configured: the file URL allowlist only accepts https (fileObject rows).
beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_IMAGE_BASE_URL", "");
});
afterEach(() => {
    vi.unstubAllEnvs();
});

describe.each(STRUCTURED_RULES)("structured-rule parity: %s", (rule) => {
    expectLegacy(rule, structuredRuleTables[rule]);
    expectZod(rule, structuredRuleTables[rule]);
});

describe("object per-field params (maxDepth / allowArrays)", () => {
    it.each(objectParamsRows)("legacy: $label", ({ params, input, expected }) => {
        expect(validateSafeObject(input, params.maxDepth, 0, undefined, params.allowArrays)).toEqual(
            expected.length > 0 ? expected[0] : { err: false },
        );
    });

    it.each(objectParamsRows)("zod: $label", ({ params, input, expected }) => {
        expect(runRuleSchema(objectRule(params), input)).toEqual(expected);
        expect(validate("f", input, {}, { f: { validation: "object", ...params } })).toEqual({
            err: expected.length > 0,
            name: "f",
            result: expected,
        });
    });

    it("object field without params uses the defaults (maxDepth 3, no arrays)", () => {
        expect(validate("f", { a: [1] }, {}, { f: { validation: "object", required: true } }).result).toEqual([
            {
                err: true,
                message: 'Invalid value type "object" for key "a" (only primitives and nested objects allowed)',
            },
        ]);
    });
});

describe("fileObject reads the storage env at parse time (D5)", () => {
    it("picks up env stubbed after the schema was built", () => {
        const schema = getRuleSchema("fileObject");
        if (!schema) throw new Error('rule "fileObject" is not registered');
        const httpsElsewhere = fileObjectOf({ url: "https://cdn.example/a.pdf" });

        expect(runRuleSchema(schema, httpsElsewhere)).toEqual([]);
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
        expect(runRuleSchema(schema, httpsElsewhere)).toEqual([FILE_NOT_STORAGE]);
        expect(runRuleSchema(schema, fileObjectOf({ url: STORAGE_URL }))).toEqual([]);
    });

    it("accepts a local storage URL when NEXT_PUBLIC_IMAGE_BASE_URL is set", () => {
        vi.stubEnv("NEXT_PUBLIC_IMAGE_BASE_URL", "http://localhost:3000/uploads");
        const value = fileObjectOf({ url: "http://localhost:3000/uploads/t/a.pdf" });
        expect(validate("f", value, {}, { f: { validation: "fileObject", required: true } }).result).toEqual([]);
    });

    it("uses an injected RuleContext env instead of process.env", () => {
        const ctx: RuleContext = { ...defaultRuleContext, env: () => ({ supabaseUrl: SUPABASE }) };
        const schema = getRuleSchema("fileObject", ctx);
        if (!schema) throw new Error('rule "fileObject" is not registered');
        expect(runRuleSchema(schema, fileObjectOf({ url: STORAGE_URL }))).toEqual([]);
        expect(runRuleSchema(schema, fileObjectOf())).toEqual([FILE_NOT_STORAGE]);
    });
});

describe("structured-rule invariant (live validate() path)", () => {
    it.each([
        [
            { validation: "object" },
            { $where: 1 },
            [{ err: true, message: 'Invalid key "$where": MongoDB operators not allowed' }],
        ],
        [{ validation: "object", allowArrays: true }, { a: [1] }, []],
        [{ validation: "fileObject" }, null, []],
        [{ validation: "fileObject" }, { fileId: "f", name: "n", url: "http://x" }, [FILE_NOT_STORAGE]],
    ] as const)("%j %j", (rule, input, expected) => {
        expect(validate("f", input, {}, { f: rule }).result).toEqual(expected);
    });
});
