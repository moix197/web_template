import type { ValidationRuleName } from "@moix197/helpers";
import type { ValidationResponse } from "../../rules/ruleSchema";
import type { ParityTable, ParityTables } from "./parityHarness";

// Literal expectations for the structured rules (D4), taken from the legacy chains in
// `validationsPerField`:
//   object        → validateSafeObject (maxDepth 3, no arrays; first error only)
//   fileObject    → validateFileObject (first error only; URL allowlist from NEXT_PUBLIC_* env)
//   mentionsArray → validateMentionsArray (first error only; falsy values pass)
//   richText      → validateRichText (validation only; sanitising is a server post-step)
// fileObject rows assume no storage env (NO_STORAGE_ENV): only https URLs pass.

const NOT_OBJECT = { err: true, message: "Value must be an object (not array, null, or primitive)" };
const invalidType = (type: string, key: string) => ({
    err: true,
    message: `Invalid value type "${type}" for key "${key}" (only primitives and nested objects allowed)`,
});
export const tooDeep = (maxDepth: number) => ({
    err: true,
    message: `Object nesting too deep (max ${maxDepth} levels)`,
});

const object: ParityTable = [
    { label: '""', input: "", expected: [NOT_OBJECT] },
    { label: '"   "', input: "   ", expected: [NOT_OBJECT] },
    { label: "undefined", input: undefined, expected: [NOT_OBJECT] },
    { label: "null", input: null, expected: [NOT_OBJECT] },
    { label: "[]", input: [], expected: [NOT_OBJECT] },
    { label: "0", input: 0, expected: [NOT_OBJECT] },
    { label: "5", input: 5, expected: [NOT_OBJECT] },
    { label: "true", input: true, expected: [NOT_OBJECT] },
    { label: "false", input: false, expected: [NOT_OBJECT] },
    { label: '"abc"', input: "abc", expected: [NOT_OBJECT] },
    { label: "{}", input: {}, expected: [] },
    { label: "null-prototype {}", input: Object.create(null), expected: [] },
    { label: "flat primitives", input: { name: "Alice", age: 30, ok: true, n: null }, expected: [] },
    { label: "nested depth 3", input: { a: { b: { c: { d: 1 } } } }, expected: [] },
    { label: "nested depth 4", input: { a: { b: { c: { d: { e: 1 } } } } }, expected: [tooDeep(3)] },
    {
        label: "{ $where: 1 }",
        input: { $where: 1 },
        expected: [{ err: true, message: 'Invalid key "$where": MongoDB operators not allowed' }],
    },
    {
        label: "nested $gt",
        input: { password: { $gt: "" } },
        expected: [{ err: true, message: 'Invalid key "$gt": MongoDB operators not allowed' }],
    },
    {
        label: "__proto__ via JSON.parse",
        input: JSON.parse('{"__proto__":{"isAdmin":true}}'),
        expected: [{ err: true, message: 'Invalid key "__proto__": Double-underscore keys not allowed' }],
    },
    {
        label: "__defineGetter__",
        input: { __defineGetter__: 1 },
        expected: [
            { err: true, message: 'Invalid key "__defineGetter__": Double-underscore keys not allowed' },
        ],
    },
    {
        label: "constructor",
        input: { constructor: { prototype: {} } },
        expected: [{ err: true, message: 'Invalid key "constructor": Prototype pollution attempt blocked' }],
    },
    {
        label: "prototype",
        input: { prototype: 1 },
        expected: [{ err: true, message: 'Invalid key "prototype": Prototype pollution attempt blocked' }],
    },
    {
        label: "first error only (key order)",
        input: { a: { $gt: 1 }, constructor: 1 },
        expected: [{ err: true, message: 'Invalid key "$gt": MongoDB operators not allowed' }],
    },
    { label: "array value (arrays off)", input: { tags: ["a"] }, expected: [invalidType("object", "tags")] },
    { label: "function value", input: { fn: () => 1 }, expected: [invalidType("function", "fn")] },
    { label: "undefined value", input: { u: undefined }, expected: [invalidType("undefined", "u")] },
    { label: "bigint value", input: { n: BigInt(1) }, expected: [invalidType("bigint", "n")] },
    { label: "> 10 KB", input: { big: "x".repeat(10_001) }, expected: [{ err: true, message: "Object too large (max 10KB)" }] },
];

/** `object` rows that need per-field params (`maxDepth` / `allowArrays`). */
export interface ObjectParamsRow {
    readonly label: string;
    readonly params: { readonly maxDepth?: number; readonly allowArrays?: boolean };
    readonly input: unknown;
    readonly expected: readonly ValidationResponse[];
}

export const objectParamsRows: readonly ObjectParamsRow[] = [
    { label: "{ a: [1] } arrays on", params: { allowArrays: true }, input: { a: [1] }, expected: [] },
    {
        label: "{ a: [1] } arrays off",
        params: { allowArrays: false },
        input: { a: [1] },
        expected: [invalidType("object", "a")],
    },
    {
        label: "array of objects with $ key",
        params: { allowArrays: true },
        input: { a: [{ $x: 1 }] },
        expected: [{ err: true, message: 'Invalid key "$x": MongoDB operators not allowed' }],
    },
    {
        label: "array item function",
        params: { allowArrays: true },
        input: { a: [() => 1] },
        expected: [{ err: true, message: 'Invalid array item type "function"' }],
    },
    {
        label: "nested arrays over maxDepth 1",
        params: { maxDepth: 1, allowArrays: true },
        input: { a: [[1]] },
        expected: [tooDeep(1)],
    },
    { label: "maxDepth 1, depth 2", params: { maxDepth: 1 }, input: { a: { b: { c: 1 } } }, expected: [tooDeep(1)] },
    { label: "maxDepth 5, depth 4", params: { maxDepth: 5 }, input: { a: { b: { c: { d: { e: 1 } } } } }, expected: [] },
    { label: "array root rejected even with arrays on", params: { allowArrays: true }, input: [1], expected: [NOT_OBJECT] },
];

const FILE_NOT_OBJECT = { err: true, message: "File must be an object or null" };
const FILE_MISSING = { err: true, message: "File object must have fileId, name, and url" };
export const FILE_NOT_STORAGE = { err: true, message: "File URL must point to the configured file storage" };
export const fileObjectOf = (overrides: Record<string, unknown> = {}) => ({
    fileId: "64b7f0c2a1b2c3d4e5f60719",
    name: "a.pdf",
    url: "https://cdn.example/a.pdf",
    ...overrides,
});

const fileObject: ParityTable = [
    { label: '""', input: "", expected: [FILE_NOT_OBJECT] },
    { label: '"   "', input: "   ", expected: [FILE_NOT_OBJECT] },
    { label: "undefined", input: undefined, expected: [] },
    { label: "null", input: null, expected: [] },
    { label: "[]", input: [], expected: [FILE_NOT_OBJECT] },
    { label: "0", input: 0, expected: [FILE_NOT_OBJECT] },
    { label: "5", input: 5, expected: [FILE_NOT_OBJECT] },
    { label: "true", input: true, expected: [FILE_NOT_OBJECT] },
    { label: "false", input: false, expected: [FILE_NOT_OBJECT] },
    { label: '"abc"', input: "abc", expected: [FILE_NOT_OBJECT] },
    { label: "{}", input: {}, expected: [FILE_MISSING] },
    { label: "valid https file", input: fileObjectOf(), expected: [] },
    {
        label: "valid with optional fields",
        input: fileObjectOf({ mimeType: "application/pdf", size: 10, uploadedAt: "2026-01-01" }),
        expected: [],
    },
    { label: "http url, no storage env", input: { fileId: "f", name: "n", url: "http://x" }, expected: [FILE_NOT_STORAGE] },
    { label: "url with credentials", input: fileObjectOf({ url: "https://u:p@cdn.example/a" }), expected: [FILE_NOT_STORAGE] },
    { label: "unparsable url", input: fileObjectOf({ url: "not a url" }), expected: [FILE_NOT_STORAGE] },
    { label: "empty fileId", input: fileObjectOf({ fileId: "" }), expected: [FILE_MISSING] },
    {
        label: "numeric fileId",
        input: fileObjectOf({ fileId: 5 }),
        expected: [{ err: true, message: "File ID must be a non-empty string" }],
    },
    { label: "numeric name", input: fileObjectOf({ name: 5 }), expected: [{ err: true, message: "File name must be a string" }] },
    {
        label: "name with <",
        input: fileObjectOf({ name: "<b>.pdf" }),
        expected: [{ err: true, message: "File name contains invalid characters" }],
    },
    {
        label: "numeric url",
        input: fileObjectOf({ url: 5 }),
        expected: [{ err: true, message: "File URL must be a non-empty string" }],
    },
    {
        label: "numeric mimeType",
        input: fileObjectOf({ mimeType: 5 }),
        expected: [{ err: true, message: "MIME type must be a string" }],
    },
    { label: "string size", input: fileObjectOf({ size: "10" }), expected: [{ err: true, message: "File size must be a number" }] },
    {
        label: "bad uploadedAt",
        input: fileObjectOf({ uploadedAt: "01/01/2026" }),
        expected: [{ err: true, message: "Invalid uploadedAt date" }],
    },
    {
        label: "first error only (name before url)",
        input: fileObjectOf({ name: "a|b", url: "http://x" }),
        expected: [{ err: true, message: "File name contains invalid characters" }],
    },
];

const SUBJECT_ID = "64b7f0c2a1b2c3d4e5f60719";
const mentionOf = (overrides: Record<string, unknown> = {}) => ({
    subjectId: SUBJECT_ID,
    display: { name: "Ana", email: "ana@example.com" },
    ...overrides,
});
const MENTIONS_NOT_ARRAY = { err: true, message: "Mentions must be an array" };

const mentionsArray: ParityTable = [
    { label: '""', input: "", expected: [] },
    { label: '"   "', input: "   ", expected: [MENTIONS_NOT_ARRAY] },
    { label: "undefined", input: undefined, expected: [] },
    { label: "null", input: null, expected: [] },
    { label: "[]", input: [], expected: [] },
    { label: "0", input: 0, expected: [] },
    { label: "5", input: 5, expected: [MENTIONS_NOT_ARRAY] },
    { label: "true", input: true, expected: [MENTIONS_NOT_ARRAY] },
    { label: "false", input: false, expected: [] },
    { label: "{}", input: {}, expected: [MENTIONS_NOT_ARRAY] },
    { label: '"abc"', input: "abc", expected: [MENTIONS_NOT_ARRAY] },
    { label: "valid mention", input: [mentionOf()], expected: [] },
    { label: "[5]", input: [5], expected: [{ err: true, message: "Each mention must be an object" }] },
    { label: "[null]", input: [null], expected: [{ err: true, message: "Each mention must be an object" }] },
    { label: "[{}]", input: [{}], expected: [{ err: true, message: "Each mention must have a valid subjectId" }] },
    {
        label: "bad subjectId",
        input: [mentionOf({ subjectId: "x" })],
        expected: [{ err: true, message: "Mention subjectId must be a valid ObjectId" }],
    },
    {
        label: "no display",
        input: [mentionOf({ display: undefined })],
        expected: [{ err: true, message: "Mention display object is required" }],
    },
    {
        label: "display without name",
        input: [mentionOf({ display: { email: "ana@example.com" } })],
        expected: [{ err: true, message: "Mention display name is required" }],
    },
    {
        label: "name with <",
        input: [mentionOf({ display: { name: "<b>", email: "ana@example.com" } })],
        expected: [{ err: true, message: "Mention name contains invalid characters" }],
    },
    {
        label: "display without email",
        input: [mentionOf({ display: { name: "Ana" } })],
        expected: [{ err: true, message: "Mention display email is required" }],
    },
    {
        label: "bad email",
        input: [mentionOf({ display: { name: "Ana", email: "ana@x" } })],
        expected: [{ err: true, message: "Invalid email in mention display" }],
    },
    {
        label: "first error only (second mention)",
        input: [mentionOf(), mentionOf({ subjectId: "x" }), 5],
        expected: [{ err: true, message: "Mention subjectId must be a valid ObjectId" }],
    },
];

const RICH_NOT_STRING = { err: true, message: "Rich text must be a string" };

const richText: ParityTable = [
    { label: '""', input: "", expected: [] },
    { label: '"   "', input: "   ", expected: [] },
    { label: "undefined", input: undefined, expected: [RICH_NOT_STRING] },
    { label: "null", input: null, expected: [RICH_NOT_STRING] },
    { label: "[]", input: [], expected: [RICH_NOT_STRING] },
    { label: "0", input: 0, expected: [RICH_NOT_STRING] },
    { label: "5", input: 5, expected: [RICH_NOT_STRING] },
    { label: "true", input: true, expected: [RICH_NOT_STRING] },
    { label: "false", input: false, expected: [RICH_NOT_STRING] },
    { label: "{}", input: {}, expected: [RICH_NOT_STRING] },
    { label: "paragraph", input: "<p>Hello <strong>world</strong></p>", expected: [] },
    { label: "<script>", input: "<p>x</p><script>alert(1)</script>", expected: [{ err: true, message: "Unsafe HTML tags detected" }] },
    { label: "<IFRAME> (case-insensitive)", input: "<IFRAME src=x>", expected: [{ err: true, message: "Unsafe HTML tags detected" }] },
    {
        label: "onerror attribute",
        input: '<img src="x" onerror="alert(1)">',
        expected: [{ err: true, message: "Unsafe HTML attributes detected" }],
    },
    { label: "backtick", input: "<p>a`b</p>", expected: [{ err: true, message: "Backticks are not allowed" }] },
    // Quirk kept (D1): `javascript:` is only blocked when followed by `=`; the sanitizer is the boundary.
    { label: "javascript: href (blocklist gap)", input: '<a href="javascript:alert(1)">x</a>', expected: [] },
];

export const STRUCTURED_RULES = ["object", "fileObject", "mentionsArray", "richText"] as const satisfies readonly ValidationRuleName[];

export const structuredRuleTables = {
    object,
    fileObject,
    mentionsArray,
    richText,
} satisfies ParityTables;
