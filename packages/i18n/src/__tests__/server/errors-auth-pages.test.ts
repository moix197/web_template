/**
 * Phase 4 — auth page strings (pwa-bridge-done + verify Suspense fallback)
 *
 * For each new `auth.*` key added in Phase 4:
 *   - `uiStrings.auth.<key>.en` is a non-empty string
 *   - `uiStrings.auth.<key>.es` is a non-empty string
 *   - Neither leaf is undefined
 *
 * Next.js Server Components cannot be unit-tested in isolation in the current
 * setup. This test validates the string data that the Server Components and
 * Client Component consume; manual smoke tests cover the rendered output.
 */
import { describe, it, expect } from "vitest";
import { uiStrings } from "../../uiStrings";

const PHASE_4_AUTH_KEYS = [
    "pwaBridgeDoneErrorHeading",
    "pwaBridgeDoneErrorSubtext",
    "pwaBridgeDoneGmailHeading",
    "pwaBridgeDoneSubtext",
    "pwaBridgeDoneHeading",
    "suspenseFallback",
] as const;

describe("Phase 4 auth page strings — EN leaves are non-empty", () => {
    for (const key of PHASE_4_AUTH_KEYS) {
        it(`auth.${key}.en is a non-empty string`, () => {
            const value = uiStrings.auth[key].en;
            expect(typeof value).toBe("string");
            expect(value.length).toBeGreaterThan(0);
        });
    }
});

describe("Phase 4 auth page strings — ES leaves are non-empty", () => {
    for (const key of PHASE_4_AUTH_KEYS) {
        it(`auth.${key}.es is a non-empty string`, () => {
            const value = uiStrings.auth[key].es;
            expect(typeof value).toBe("string");
            expect(value.length).toBeGreaterThan(0);
        });
    }
});

describe("Phase 4 auth page strings — no undefined values", () => {
    for (const key of PHASE_4_AUTH_KEYS) {
        it(`auth.${key} has defined EN and ES leaves in uiStrings`, () => {
            expect(uiStrings.auth[key].en).toBeDefined();
            expect(uiStrings.auth[key].es).toBeDefined();
        });
    }
});

describe("Phase 4 auth page strings — EN and ES differ", () => {
    for (const key of PHASE_4_AUTH_KEYS) {
        it(`auth.${key} EN and ES are not identical`, () => {
            expect(uiStrings.auth[key].en).not.toBe(uiStrings.auth[key].es);
        });
    }
});
