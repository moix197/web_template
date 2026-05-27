import { describe, it, expect, vi, afterEach } from "vitest";
import { isPwaStandaloneMode } from "../pwa/isPwaStandaloneMode";

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("isPwaStandaloneMode — SSR guard", () => {
    it("returns false when window is undefined (SSR context)", () => {
        vi.stubGlobal("window", undefined);
        expect(isPwaStandaloneMode()).toBe(false);
    });
});

describe("isPwaStandaloneMode — browser with standalone media query", () => {
    it("returns true when display-mode: standalone matches", () => {
        vi.stubGlobal("window", {
            matchMedia: (query: string) => ({
                matches: query === "(display-mode: standalone)",
                media: query,
                onchange: null,
                addListener: vi.fn(),
                removeListener: vi.fn(),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                dispatchEvent: vi.fn(),
            }),
        });

        expect(isPwaStandaloneMode()).toBe(true);
    });
});

describe("isPwaStandaloneMode — browser without standalone media query", () => {
    it("returns false when display-mode: standalone does not match", () => {
        vi.stubGlobal("window", {
            matchMedia: (_query: string) => ({
                matches: false,
                media: _query,
                onchange: null,
                addListener: vi.fn(),
                removeListener: vi.fn(),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                dispatchEvent: vi.fn(),
            }),
        });

        expect(isPwaStandaloneMode()).toBe(false);
    });
});
