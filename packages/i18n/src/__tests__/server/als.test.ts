import { describe, it, expect } from "vitest";
import { runWithLocale, getRequestLocale } from "../../server/als";

describe("ALS locale store (als.ts)", () => {
    it("returns 'en' outside any ALS context", () => {
        expect(getRequestLocale()).toBe("en");
    });

    it("returns the locale set by runWithLocale inside the callback", () => {
        let captured: string | undefined;
        runWithLocale("es", () => {
            captured = getRequestLocale();
        });
        expect(captured).toBe("es");
    });

    it("restores the outer locale after the inner runWithLocale completes", () => {
        let inner: string | undefined;
        let outer: string | undefined;

        runWithLocale("es", () => {
            runWithLocale("en", () => {
                inner = getRequestLocale();
            });
            outer = getRequestLocale();
        });

        expect(inner).toBe("en");
        expect(outer).toBe("es");
    });

    it("does not leak the locale outside the runWithLocale callback", () => {
        runWithLocale("es", () => {
            // no-op — just enter the scope
        });
        // After the callback exits the store is gone; we should be back to "en" default
        expect(getRequestLocale()).toBe("en");
    });
});
