import type { ValidationRuleName } from "@moix197/helpers";
import type { ParityTable, ParityTables } from "./parityHarness";

// Literal expectations for the identifier and contact family (D4). Legacy chains:
//   name           → emptyString, name (/^[a-zA-Z0-9\s]*$/ on String(value))
//   letters        → emptyString, plainText
//   lettersAllowEmptyString → plainText
//   relativeURL    → relativeURL
//   email          → emptyString, email (custom regex)
//   objectId       → emptyString, objectId (falsy passes, else 24 hex)
//   status         → emptyString, userStatus (strict equality with 4 values)
//   apiCredential  → emptyString, apiCredential
// Loose typing is intentional parity (D1). plainText calls `value.trim()` only when the
// dangerous-character regex does not match, so non-strings whose String() is clean throw
// a TypeError, while `0` / `5` / `{}` fail the regex first and return an error instead.
// apiCredential calls `value.includes`, so truthy non-strings throw.

const EMPTY = { err: true, message: "value is empty" };
const NAME = { err: true, message: "only numbers, letters and blank spaces are allowed" };
const PLAIN = {
    err: true,
    message: "Only letters, spaces, hyphens, and apostrophes are allowed",
};
const RELATIVE_URL = { err: true, message: "Please enter a valid relative URL" };
const EMAIL = { err: true, message: "please enter a valid email" };
const OBJECT_ID = {
    err: true,
    message: "Invalid ObjectId format (must be 24 hex characters)",
};
const STATUS = { err: true, message: "Invalid status value, please check and try again" };
const API_EMPTY = { err: true, message: "API credential cannot be empty" };
const API_NULL_BYTE = { err: true, message: "Invalid characters in credential" };
const API_FORMAT = { err: true, message: "Invalid API credential format" };

const nullProto = (): object => Object.create(null);

const name: ParityTable = [
    { label: '""', input: "", expected: [EMPTY] },
    { label: '"   "', input: "   ", expected: [] },
    { label: "undefined", input: undefined, expected: [] },
    { label: "null", input: null, expected: [] },
    { label: "[]", input: [], expected: [EMPTY] },
    { label: "0", input: 0, expected: [] },
    { label: "5", input: 5, expected: [] },
    { label: "true", input: true, expected: [] },
    { label: "false", input: false, expected: [] },
    { label: "{}", input: {}, expected: [NAME] },
    { label: "passing string", input: "John Smith 2", expected: [] },
    { label: "failing string", input: "a-b", expected: [NAME] },
    { label: "null-prototype object", input: nullProto(), throws: TypeError },
    { label: "symbol", input: Symbol("s"), throws: TypeError },
];

const letters: ParityTable = [
    { label: '""', input: "", expected: [EMPTY, PLAIN] },
    { label: '"   "', input: "   ", expected: [PLAIN] },
    { label: "undefined", input: undefined, throws: TypeError },
    { label: "null", input: null, throws: TypeError },
    { label: "[]", input: [], throws: TypeError },
    { label: "0", input: 0, expected: [PLAIN] },
    { label: "5", input: 5, expected: [PLAIN] },
    { label: "true", input: true, throws: TypeError },
    { label: "false", input: false, throws: TypeError },
    { label: "{}", input: {}, expected: [PLAIN] },
    { label: "passing string", input: "José García-O'Brien", expected: [] },
    { label: "failing string (digits)", input: "abc123", expected: [PLAIN] },
    { label: '"<b>"', input: "<b>", expected: [PLAIN] },
    { label: "null-prototype object", input: nullProto(), throws: TypeError },
    { label: "symbol", input: Symbol("s"), throws: TypeError },
];

const lettersAllowEmptyString: ParityTable = [
    { label: '""', input: "", expected: [PLAIN] },
    { label: '"   "', input: "   ", expected: [PLAIN] },
    { label: "undefined", input: undefined, throws: TypeError },
    { label: "null", input: null, throws: TypeError },
    { label: "[]", input: [], throws: TypeError },
    { label: "0", input: 0, expected: [PLAIN] },
    { label: "5", input: 5, expected: [PLAIN] },
    { label: "true", input: true, throws: TypeError },
    { label: "false", input: false, throws: TypeError },
    { label: "{}", input: {}, expected: [PLAIN] },
    { label: "passing string", input: "José García-O'Brien", expected: [] },
    { label: "failing string (digits)", input: "abc123", expected: [PLAIN] },
    { label: "null-prototype object", input: nullProto(), throws: TypeError },
    { label: "symbol", input: Symbol("s"), throws: TypeError },
];

const relativeURL: ParityTable = [
    { label: '""', input: "", expected: [RELATIVE_URL] },
    { label: '"   "', input: "   ", expected: [RELATIVE_URL] },
    { label: "undefined", input: undefined, expected: [] },
    { label: "null", input: null, expected: [] },
    { label: "[]", input: [], expected: [RELATIVE_URL] },
    { label: "0", input: 0, expected: [] },
    { label: "5", input: 5, expected: [] },
    { label: "true", input: true, expected: [] },
    { label: "false", input: false, expected: [] },
    { label: "{}", input: {}, expected: [RELATIVE_URL] },
    { label: "passing string", input: "/dashboard/settings", expected: [] },
    { label: "passing without slash", input: "settings", expected: [] },
    { label: "failing string (space)", input: "/a b", expected: [RELATIVE_URL] },
    { label: "failing string (quote)", input: '/a"b', expected: [RELATIVE_URL] },
    { label: "null-prototype object", input: nullProto(), throws: TypeError },
    { label: "symbol", input: Symbol("s"), throws: TypeError },
];

const email: ParityTable = [
    { label: '""', input: "", expected: [EMPTY, EMAIL] },
    { label: '"   "', input: "   ", expected: [EMAIL] },
    { label: "undefined", input: undefined, expected: [EMAIL] },
    { label: "null", input: null, expected: [EMAIL] },
    { label: "[]", input: [], expected: [EMPTY, EMAIL] },
    { label: "0", input: 0, expected: [EMAIL] },
    { label: "5", input: 5, expected: [EMAIL] },
    { label: "true", input: true, expected: [EMAIL] },
    { label: "false", input: false, expected: [EMAIL] },
    { label: "{}", input: {}, expected: [EMAIL] },
    { label: "passing string", input: "user+tag@mail.com.ar", expected: [] },
    { label: "failing string (no TLD)", input: "a@b", expected: [EMAIL] },
    { label: "failing string (no @)", input: "plain", expected: [EMAIL] },
    { label: "null-prototype object", input: nullProto(), throws: TypeError },
    { label: "symbol", input: Symbol("s"), throws: TypeError },
];

const objectId: ParityTable = [
    { label: '""', input: "", expected: [EMPTY] },
    { label: '"   "', input: "   ", expected: [OBJECT_ID] },
    { label: "undefined", input: undefined, expected: [] },
    { label: "null", input: null, expected: [] },
    { label: "[]", input: [], expected: [EMPTY, OBJECT_ID] },
    { label: "0", input: 0, expected: [] },
    { label: "5", input: 5, expected: [OBJECT_ID] },
    { label: "true", input: true, expected: [OBJECT_ID] },
    { label: "false", input: false, expected: [] },
    { label: "{}", input: {}, expected: [OBJECT_ID] },
    { label: "passing string", input: "507f1f77bcf86cd799439011", expected: [] },
    { label: "passing uppercase hex", input: "507F1F77BCF86CD799439011", expected: [] },
    { label: "failing string (23 hex)", input: "507f1f77bcf86cd79943901", expected: [OBJECT_ID] },
    { label: "failing string (non hex)", input: "zzzzzzzzzzzzzzzzzzzzzzzz", expected: [OBJECT_ID] },
    { label: "null-prototype object", input: nullProto(), throws: TypeError },
    { label: "symbol", input: Symbol("s"), throws: TypeError },
];

const status: ParityTable = [
    { label: '""', input: "", expected: [EMPTY, STATUS] },
    { label: '"   "', input: "   ", expected: [STATUS] },
    { label: "undefined", input: undefined, expected: [STATUS] },
    { label: "null", input: null, expected: [STATUS] },
    { label: "[]", input: [], expected: [EMPTY, STATUS] },
    { label: "0", input: 0, expected: [STATUS] },
    { label: "5", input: 5, expected: [STATUS] },
    { label: "true", input: true, expected: [STATUS] },
    { label: "false", input: false, expected: [STATUS] },
    { label: "{}", input: {}, expected: [STATUS] },
    { label: '"active"', input: "active", expected: [] },
    { label: '"inactive"', input: "inactive", expected: [] },
    { label: '"hold"', input: "hold", expected: [] },
    { label: '"revision"', input: "revision", expected: [] },
    { label: "failing string (case)", input: "Active", expected: [STATUS] },
    { label: "null-prototype object", input: nullProto(), expected: [STATUS] },
    { label: "symbol", input: Symbol("s"), expected: [STATUS] },
];

const apiCredential: ParityTable = [
    { label: '""', input: "", expected: [EMPTY, API_EMPTY] },
    { label: '"   "', input: "   ", expected: [] },
    { label: "undefined", input: undefined, expected: [API_EMPTY] },
    { label: "null", input: null, expected: [API_EMPTY] },
    { label: "[]", input: [], expected: [EMPTY, API_EMPTY] },
    { label: "0", input: 0, expected: [API_EMPTY] },
    { label: "5", input: 5, throws: TypeError },
    { label: "true", input: true, throws: TypeError },
    { label: "false", input: false, expected: [API_EMPTY] },
    { label: "{}", input: {}, throws: TypeError },
    { label: "passing string", input: "sk_live_Abc123!@#", expected: [] },
    { label: "failing string (null byte)", input: "ab\0c", expected: [API_NULL_BYTE] },
    { label: "failing string (non-ASCII)", input: "clavé", expected: [API_FORMAT] },
    { label: "null-prototype object", input: nullProto(), throws: TypeError },
    { label: "symbol", input: Symbol("s"), throws: TypeError },
];

export const IDENTIFIER_RULES = [
    "name",
    "letters",
    "lettersAllowEmptyString",
    "relativeURL",
    "email",
    "objectId",
    "status",
    "apiCredential",
] as const satisfies readonly ValidationRuleName[];

export const identifierRuleTables: Record<(typeof IDENTIFIER_RULES)[number], ParityTable> = {
    name,
    letters,
    lettersAllowEmptyString,
    relativeURL,
    email,
    objectId,
    status,
    apiCredential,
} satisfies ParityTables;
