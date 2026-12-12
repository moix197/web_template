import type { ValidationRuleName } from "@moix197/helpers";
import type { ParityTable, ParityTables } from "./parityHarness";

// Literal expectations for the legacy names (D4), taken from the legacy functions in
// `formSubmission.ts` (`validateTargetData`, `validateRedemType`, `validateVesting`), with the
// clock fixed at NOW. `paymentMethods` (empty chain) has no table: it fails closed through the
// engine and is covered in the parity test.
//   target  → loose `==` on `value.value` ("private" | "open"); throws on null/undefined
//   redeem  → strict `===` on `value.value` ("airdrop" | "claim" | "claimableAirdrop")
//   vesting → `value.value == false` passes; else parts, interval, date checked in that order,
//             first failure only. `nextDate` can never pass (length 8 vs ISO length 10), so an
//             active vesting always fails. Throws on null/undefined.

export const NOW = new Date("2026-01-01T00:00:00Z");

const TARGET = { err: true, message: "Please check your sale target" };
const REDEEM = { err: true, message: "Please check how your user get the funds" };
const PARTS = { err: true, message: "Please check the vesting parts" };
const INTERVAL = { err: true, message: "Please check the vesting interval" };
const DATE = { err: true, message: "Please check the vesting date" };

const target: ParityTable = [
    { label: '""', input: "", expected: [TARGET] },
    { label: '"   "', input: "   ", expected: [TARGET] },
    { label: "undefined", input: undefined, throws: TypeError },
    { label: "null", input: null, throws: TypeError },
    { label: "[]", input: [], expected: [TARGET] },
    { label: "0", input: 0, expected: [TARGET] },
    { label: "5", input: 5, expected: [TARGET] },
    { label: "true", input: true, expected: [TARGET] },
    { label: "false", input: false, expected: [TARGET] },
    { label: "{}", input: {}, expected: [TARGET] },
    { label: '"private" (string)', input: "private", expected: [TARGET] },
    { label: '{ value: "private" }', input: { value: "private" }, expected: [] },
    { label: '{ value: "open" }', input: { value: "open" }, expected: [] },
    { label: '{ value: "Open" }', input: { value: "Open" }, expected: [TARGET] },
    { label: '{ value: "closed" }', input: { value: "closed" }, expected: [TARGET] },
    { label: "{ value: undefined }", input: { value: undefined }, expected: [TARGET] },
    { label: "{ value: null }", input: { value: null }, expected: [TARGET] },
    { label: '{ value: ["open"] } (loose ==)', input: { value: ["open"] }, expected: [] },
];

const redeem: ParityTable = [
    { label: '""', input: "", expected: [REDEEM] },
    { label: '"   "', input: "   ", expected: [REDEEM] },
    { label: "undefined", input: undefined, throws: TypeError },
    { label: "null", input: null, throws: TypeError },
    { label: "[]", input: [], expected: [REDEEM] },
    { label: "0", input: 0, expected: [REDEEM] },
    { label: "5", input: 5, expected: [REDEEM] },
    { label: "true", input: true, expected: [REDEEM] },
    { label: "false", input: false, expected: [REDEEM] },
    { label: "{}", input: {}, expected: [REDEEM] },
    { label: '"airdrop" (string)', input: "airdrop", expected: [REDEEM] },
    { label: '{ value: "airdrop" }', input: { value: "airdrop" }, expected: [] },
    { label: '{ value: "claim" }', input: { value: "claim" }, expected: [] },
    { label: '{ value: "claimableAirdrop" }', input: { value: "claimableAirdrop" }, expected: [] },
    { label: '{ value: "Claim" }', input: { value: "Claim" }, expected: [REDEEM] },
    { label: "{ value: undefined }", input: { value: undefined }, expected: [REDEEM] },
    { label: '{ value: ["claim"] } (strict ===)', input: { value: ["claim"] }, expected: [REDEEM] },
];

const active = { value: true, parts: "3", interval: "30", nextDate: "2026-02-01" };

const vesting: ParityTable = [
    { label: '""', input: "", expected: [PARTS] },
    { label: '"   "', input: "   ", expected: [PARTS] },
    { label: "undefined", input: undefined, throws: TypeError },
    { label: "null", input: null, throws: TypeError },
    { label: "[]", input: [], expected: [PARTS] },
    { label: "0", input: 0, expected: [PARTS] },
    { label: "5", input: 5, expected: [PARTS] },
    { label: "true", input: true, expected: [PARTS] },
    { label: "false", input: false, expected: [PARTS] },
    { label: "{}", input: {}, expected: [PARTS] },
    { label: "{ value: false }", input: { value: false }, expected: [] },
    { label: "{ value: 0 } (loose ==)", input: { value: 0 }, expected: [] },
    { label: '{ value: "" } (loose ==)', input: { value: "" }, expected: [] },
    { label: '{ value: "0" } (loose ==)', input: { value: "0" }, expected: [] },
    { label: "{ value: [] } (loose ==)", input: { value: [] }, expected: [] },
    { label: '{ value: "false" } (NaN ≠ 0)', input: { value: "false" }, expected: [PARTS] },
    { label: "{ value: null } (null ≠ false)", input: { value: null }, expected: [PARTS] },
    { label: "{ value: true } without parts", input: { value: true }, expected: [PARTS] },
    { label: "empty parts", input: { ...active, parts: "" }, expected: [PARTS] },
    { label: "non-numeric parts", input: { ...active, parts: "x" }, expected: [PARTS] },
    { label: "empty interval", input: { ...active, interval: "" }, expected: [INTERVAL] },
    { label: "non-numeric interval", input: { ...active, interval: "x" }, expected: [INTERVAL] },
    { label: "bad parts wins over bad interval", input: { ...active, parts: "x", interval: "x" }, expected: [PARTS] },
    { label: "future ISO nextDate (length 10 never completes)", input: active, expected: [DATE] },
    { label: "past ISO nextDate", input: { ...active, nextDate: "2025-01-01" }, expected: [DATE] },
    { label: "empty nextDate", input: { ...active, nextDate: "" }, expected: [DATE] },
    { label: "undefined nextDate", input: { ...active, nextDate: undefined }, expected: [DATE] },
    { label: "null nextDate", input: { ...active, nextDate: null }, expected: [DATE] },
    { label: "Date nextDate", input: { ...active, nextDate: new Date("2026-02-01T00:00:00Z") }, expected: [DATE] },
];

export const LEGACY_RULES = ["target", "redeem", "vesting"] as const satisfies readonly ValidationRuleName[];

export const legacyRuleTables = { target, redeem, vesting } satisfies ParityTables;
