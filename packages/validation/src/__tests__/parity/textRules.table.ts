import type { ValidationRuleName } from "@moix197/helpers";
import type { ParityTable, ParityTables } from "./parityHarness";

// Literal expectations for the text family (D4). Legacy chains:
//   text, logo, accountName, title           → emptyString, ampleText
//   textAllowEmptyString                     → ampleText
//   content, tiers, vault, type, teamId, vaultId → emptyString
// Loose typing is intentional parity (D1): non-strings pass unless `.length === 0`
// or `String(value)` contains `<`, `>` or a backtick; objects with no string
// conversion throw a TypeError from ampleText's regex test.

const EMPTY = { err: true, message: "value is empty" };
const HTML = { err: true, message: "HTML tags and backticks are not allowed" };

const nullProto = (): object => Object.create(null);

const nonEmptySafeText: ParityTable = [
    { label: '""', input: "", expected: [EMPTY] },
    { label: '"   "', input: "   ", expected: [] },
    { label: "undefined", input: undefined, expected: [] },
    { label: "null", input: null, expected: [] },
    { label: "[]", input: [], expected: [EMPTY] },
    { label: "0", input: 0, expected: [] },
    { label: "5", input: 5, expected: [] },
    { label: "true", input: true, expected: [] },
    { label: "false", input: false, expected: [] },
    { label: "{}", input: {}, expected: [] },
    { label: "passing string", input: "My Project, v2 - ok!", expected: [] },
    { label: '"<b>"', input: "<b>", expected: [HTML] },
    { label: "backtick", input: "a`b", expected: [HTML] },
    { label: '["<b>"]', input: ["<b>"], expected: [HTML] },
    { label: '[""]', input: [""], expected: [] },
    { label: "null-prototype object", input: nullProto(), throws: TypeError },
    { label: "symbol", input: Symbol("s"), throws: TypeError },
];

const safeTextAllowEmpty: ParityTable = [
    { label: '""', input: "", expected: [] },
    { label: '"   "', input: "   ", expected: [] },
    { label: "undefined", input: undefined, expected: [] },
    { label: "null", input: null, expected: [] },
    { label: "[]", input: [], expected: [] },
    { label: "0", input: 0, expected: [] },
    { label: "5", input: 5, expected: [] },
    { label: "true", input: true, expected: [] },
    { label: "false", input: false, expected: [] },
    { label: "{}", input: {}, expected: [] },
    { label: "passing string", input: "My Project, v2 - ok!", expected: [] },
    { label: '"<b>"', input: "<b>", expected: [HTML] },
    { label: "backtick", input: "a`b", expected: [HTML] },
    { label: '["<b>"]', input: ["<b>"], expected: [HTML] },
    { label: "null-prototype object", input: nullProto(), throws: TypeError },
    { label: "symbol", input: Symbol("s"), throws: TypeError },
];

const nonEmpty: ParityTable = [
    { label: '""', input: "", expected: [EMPTY] },
    { label: '"   "', input: "   ", expected: [] },
    { label: "undefined", input: undefined, expected: [] },
    { label: "null", input: null, expected: [] },
    { label: "[]", input: [], expected: [EMPTY] },
    { label: "0", input: 0, expected: [] },
    { label: "5", input: 5, expected: [] },
    { label: "true", input: true, expected: [] },
    { label: "false", input: false, expected: [] },
    { label: "{}", input: {}, expected: [] },
    { label: "passing string", input: "team-123", expected: [] },
    { label: '"<b>" (no content check)', input: "<b>", expected: [] },
    { label: "null-prototype object", input: nullProto(), expected: [] },
    { label: "symbol", input: Symbol("s"), expected: [] },
];

export const TEXT_RULES = [
    "text",
    "logo",
    "accountName",
    "title",
    "textAllowEmptyString",
    "content",
    "tiers",
    "vault",
    "type",
    "teamId",
    "vaultId",
] as const satisfies readonly ValidationRuleName[];

export const textRuleTables: Record<(typeof TEXT_RULES)[number], ParityTable> = {
    text: nonEmptySafeText,
    logo: nonEmptySafeText,
    accountName: nonEmptySafeText,
    title: nonEmptySafeText,
    textAllowEmptyString: safeTextAllowEmpty,
    content: nonEmpty,
    tiers: nonEmpty,
    vault: nonEmpty,
    type: nonEmpty,
    teamId: nonEmpty,
    vaultId: nonEmpty,
} satisfies ParityTables;
