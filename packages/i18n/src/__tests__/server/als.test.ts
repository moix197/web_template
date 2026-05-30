import { describe, it, expect } from "vitest";
import { runWithLocale, getRequestLocale, setRequestLocale } from "../../server/als";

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

describe("setRequestLocale", () => {
    it("mutates the current scope — getRequestLocale reflects the new value immediately", () => {
        let captured: string | undefined;
        runWithLocale("en", () => {
            setRequestLocale("es");
            captured = getRequestLocale();
        });
        expect(captured).toBe("es");
    });

    it("throw-survival property — locale is visible to catch block after inner throw unwinds", () => {
        // This directly guards the defect: a UserFacingError throw must not revert the
        // store to the outer Accept-Language locale before apiHandler's catch reads it.
        let localeInCatch: string | undefined;

        runWithLocale("en", () => {
            setRequestLocale("es");
            try {
                throw new Error("boom");
            } catch {
                localeInCatch = getRequestLocale();
            }
        });

        expect(localeInCatch).toBe("es");
    });

    it("is a no-op when called outside any runWithLocale scope", () => {
        // No store exists at module level — setRequestLocale must not throw and
        // getRequestLocale must still return the default "en" fallback.
        setRequestLocale("es");
        expect(getRequestLocale()).toBe("en");
    });

    it("nested scope creates its own store — mutation inside child does not affect outer store", () => {
        // localeAls.run() creates a new store object for the child scope.
        // Mutating the child store leaves the outer store unchanged.
        let outerLocale: string | undefined;
        runWithLocale("en", () => {
            runWithLocale("fr", () => {
                setRequestLocale("es");
            });
            outerLocale = getRequestLocale();
        });
        expect(outerLocale).toBe("en");
    });

    it("concurrent-request isolation (ALS regression guard) — mutations in parallel chains do not bleed", async () => {
        // ALS stores are per-request by construction. This asserts that in-place
        // mutation is safe under concurrent load: chain A and chain B each read
        // back only their own mutated locale.
        let localeA: string | undefined;
        let localeB: string | undefined;

        await Promise.all([
            // Chain A: start "en", mutate to "es"
            new Promise<void>((resolve) => {
                runWithLocale("en", async () => {
                    setRequestLocale("es");
                    await Promise.resolve(); // yield to the event loop
                    localeA = getRequestLocale();
                    resolve();
                });
            }),
            // Chain B: start "en", mutate to "fr"
            new Promise<void>((resolve) => {
                runWithLocale("en", async () => {
                    setRequestLocale("fr");
                    await Promise.resolve(); // yield to the event loop
                    localeB = getRequestLocale();
                    resolve();
                });
            }),
        ]);

        expect(localeA).toBe("es");
        expect(localeB).toBe("fr");
    });
});
