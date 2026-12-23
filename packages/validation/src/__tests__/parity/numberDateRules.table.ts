import type { ValidationRuleName } from "@moix197/helpers";
import type { ParityTable, ParityTables } from "./parityHarness";

// Literal expectations for the number, boolean and date family (D4), taken from the legacy
// chains in `validationsPerField`, with the clock fixed at NOW:
//   number                           → numbers
//   price, discount, totalAmount, amount, integer, parts, initialAmount,
//   availableAmount, toBuyAmount, lockedAmount → emptyString, numbers
//   boolean                          → boolean
//   date                             → date
//   end                              → emptyString, date, afterToday
//   launch                           → emptyString, isCompleted (length 8), date, afterToday
// `numbers` tests `String(value)` against /^[0-9]*\.?[0-9]*$/ plus "has a digit", so loose
// typing is parity: `5` and `true`/`null`/`undefined` are judged by their string form, and
// `integer` accepts decimals. `launch` can never pass (length 8 vs ISO length 10) and throws a
// TypeError on null/undefined (`value.length`).

export const NOW = new Date("2026-01-01T00:00:00Z");

const EMPTY = { err: true, message: "value is empty" };
const NUMBERS = { err: true, message: "only numbers and decimal point are allowed" };
const BOOLEAN = { err: true, message: "Value must be true or false" };
const PAST = {
    err: true,
    message: "the date cannot be set prior to today, please update and try again",
};
const COMPLETED = { err: true, message: "please introduce a date with the format DD/MM/YYYY" };
const REQUIRED = { err: true, message: "Date is required" };
const BAD_FORMAT = { err: true, message: "Invalid date format" };
const BAD_DATE = { err: true, message: "Invalid date" };
const BAD_TYPE = { err: true, message: "Invalid date type" };

const numbersCommon: ParityTable = [
    { label: '"19"', input: "19", expected: [] },
    { label: '"19.99"', input: "19.99", expected: [] },
    { label: '".99"', input: ".99", expected: [] },
    { label: '"19."', input: "19.", expected: [] },
    { label: '"."', input: ".", expected: [NUMBERS] },
    { label: '"-1"', input: "-1", expected: [NUMBERS] },
    { label: '"abc"', input: "abc", expected: [NUMBERS] },
    { label: '"19..99"', input: "19..99", expected: [NUMBERS] },
    { label: '"1e3"', input: "1e3", expected: [NUMBERS] },
    { label: '" 5"', input: " 5", expected: [NUMBERS] },
    { label: "5 (number)", input: 5, expected: [] },
    { label: "1.5 (number)", input: 1.5, expected: [] },
    { label: "-1 (number)", input: -1, expected: [NUMBERS] },
    { label: "undefined", input: undefined, expected: [NUMBERS] },
    { label: "null", input: null, expected: [NUMBERS] },
    { label: "true", input: true, expected: [NUMBERS] },
    { label: "{}", input: {}, expected: [NUMBERS] },
    { label: "[5]", input: [5], expected: [] },
];

const number: ParityTable = [
    ...numbersCommon,
    { label: '""', input: "", expected: [] },
    { label: "[]", input: [], expected: [NUMBERS] },
    { label: "null-prototype object", input: Object.create(null), throws: TypeError },
];

const nonEmptyNumbers: ParityTable = [
    ...numbersCommon,
    { label: '""', input: "", expected: [EMPTY] },
    { label: "[]", input: [], expected: [EMPTY, NUMBERS] },
    { label: "null-prototype object", input: Object.create(null), throws: TypeError },
];

const boolean: ParityTable = [
    { label: "true", input: true, expected: [] },
    { label: "false", input: false, expected: [] },
    { label: '"true"', input: "true", expected: [] },
    { label: '"false"', input: "false", expected: [] },
    { label: '"True"', input: "True", expected: [BOOLEAN] },
    { label: '""', input: "", expected: [BOOLEAN] },
    { label: "0", input: 0, expected: [BOOLEAN] },
    { label: "1", input: 1, expected: [BOOLEAN] },
    { label: "undefined", input: undefined, expected: [BOOLEAN] },
    { label: "null", input: null, expected: [BOOLEAN] },
    { label: "{}", input: {}, expected: [BOOLEAN] },
];

const date: ParityTable = [
    { label: '"2026-06-01"', input: "2026-06-01", expected: [] },
    { label: '"2025-12-31" (past is fine)', input: "2025-12-31", expected: [] },
    { label: '"2026-13-45"', input: "2026-13-45", expected: [BAD_DATE] },
    { label: '"01/01/2026"', input: "01/01/2026", expected: [BAD_FORMAT] },
    { label: '"   "', input: "   ", expected: [] },
    { label: '""', input: "", expected: [REQUIRED] },
    { label: "undefined", input: undefined, expected: [REQUIRED] },
    { label: "null", input: null, expected: [REQUIRED] },
    { label: "0", input: 0, expected: [REQUIRED] },
    { label: "valid Date", input: new Date("2026-06-01T00:00:00Z"), expected: [] },
    { label: "invalid Date", input: new Date("nope"), expected: [BAD_DATE] },
    { label: "5 (number)", input: 5, expected: [BAD_TYPE] },
    { label: "true", input: true, expected: [BAD_TYPE] },
    { label: "{}", input: {}, expected: [BAD_TYPE] },
    { label: "[]", input: [], expected: [BAD_TYPE] },
    { label: "false", input: false, expected: [REQUIRED] },
];

const end: ParityTable = [
    { label: '"2026-06-01"', input: "2026-06-01", expected: [] },
    { label: '"2025-12-31"', input: "2025-12-31", expected: [PAST] },
    { label: '"2026-01-01" (= now)', input: "2026-01-01", expected: [PAST] },
    { label: '"2026-01-02"', input: "2026-01-02", expected: [] },
    { label: '""', input: "", expected: [EMPTY, REQUIRED, PAST] },
    { label: '"   "', input: "   ", expected: [PAST] },
    // Slash dates parse as local time: keep this one days away from NOW so it is future in every timezone.
    { label: '"01/06/2026"', input: "01/06/2026", expected: [BAD_FORMAT] },
    { label: '"2026-13-45"', input: "2026-13-45", expected: [BAD_DATE, PAST] },
    { label: "undefined", input: undefined, expected: [REQUIRED, PAST] },
    { label: "null", input: null, expected: [REQUIRED, PAST] },
    { label: "future Date", input: new Date("2026-06-01T00:00:00Z"), expected: [] },
    { label: "past Date", input: new Date("2025-06-01T00:00:00Z"), expected: [PAST] },
    { label: "invalid Date", input: new Date("nope"), expected: [BAD_DATE, PAST] },
    { label: "5 (number)", input: 5, expected: [BAD_TYPE, PAST] },
    { label: "true", input: true, expected: [BAD_TYPE, PAST] },
    { label: "[]", input: [], expected: [EMPTY, BAD_TYPE, PAST] },
    { label: "0", input: 0, expected: [REQUIRED, PAST] },
    { label: "false", input: false, expected: [REQUIRED, PAST] },
    { label: "{}", input: {}, expected: [BAD_TYPE, PAST] },
];

const launch: ParityTable = [
    { label: '"2026-06-01" (never passes)', input: "2026-06-01", expected: [COMPLETED] },
    { label: '"2025-12-31"', input: "2025-12-31", expected: [COMPLETED, PAST] },
    { label: '"01/06/26" (length 8)', input: "01/06/26", expected: [BAD_FORMAT] },
    { label: '"20260601" (length 8)', input: "20260601", expected: [BAD_FORMAT, PAST] },
    { label: '""', input: "", expected: [EMPTY, COMPLETED, REQUIRED, PAST] },
    { label: "5 (number)", input: 5, expected: [COMPLETED, BAD_TYPE, PAST] },
    { label: "[]", input: [], expected: [EMPTY, COMPLETED, BAD_TYPE, PAST] },
    { label: "0", input: 0, expected: [COMPLETED, REQUIRED, PAST] },
    { label: "true", input: true, expected: [COMPLETED, BAD_TYPE, PAST] },
    { label: "false", input: false, expected: [COMPLETED, REQUIRED, PAST] },
    { label: "{}", input: {}, expected: [COMPLETED, BAD_TYPE, PAST] },
    { label: "future Date", input: new Date("2026-06-01T00:00:00Z"), expected: [COMPLETED] },
    { label: "past Date", input: new Date("2025-06-01T00:00:00Z"), expected: [COMPLETED, PAST] },
    { label: "undefined", input: undefined, throws: TypeError },
    { label: "null", input: null, throws: TypeError },
];

export const NUMBER_DATE_RULES = [
    "number",
    "price",
    "discount",
    "totalAmount",
    "amount",
    "integer",
    "parts",
    "initialAmount",
    "availableAmount",
    "toBuyAmount",
    "lockedAmount",
    "boolean",
    "date",
    "end",
    "launch",
] as const satisfies readonly ValidationRuleName[];

export const numberDateRuleTables = {
    number,
    price: nonEmptyNumbers,
    discount: nonEmptyNumbers,
    totalAmount: nonEmptyNumbers,
    amount: nonEmptyNumbers,
    integer: nonEmptyNumbers,
    parts: nonEmptyNumbers,
    initialAmount: nonEmptyNumbers,
    availableAmount: nonEmptyNumbers,
    toBuyAmount: nonEmptyNumbers,
    lockedAmount: nonEmptyNumbers,
    boolean,
    date,
    end,
    launch,
} satisfies ParityTables;
