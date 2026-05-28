import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock @moix197/helpers before importing storage functions
const store = new Map<string, string>();

vi.mock("@moix197/helpers", () => ({
    setLocalStorage: vi.fn((key: string, value: unknown): boolean => {
        store.set(key, JSON.stringify(value));
        return true;
    }),
    getLocalStorage: vi.fn(<T = unknown>(key: string): T | null => {
        const raw = store.get(key);
        if (raw === undefined) return null;
        return JSON.parse(raw) as T;
    }),
    detectBrowserLocale: vi.fn(() => "en"),
}));

import {
    getLocaleFromStorage,
    saveLocaleToStorage,
    detectLocale,
} from "../storage";
import { detectBrowserLocale } from "@moix197/helpers";

describe("getLocaleFromStorage / saveLocaleToStorage", () => {
    beforeEach(() => {
        store.clear();
        vi.clearAllMocks();
    });

    it("round-trips a locale value for a user", () => {
        saveLocaleToStorage("user123", "es");
        const result = getLocaleFromStorage("user123");
        expect(result).toBe("es");
    });

    it("returns null when no locale is stored", () => {
        const result = getLocaleFromStorage("user123");
        expect(result).toBeNull();
    });

    it("stores under user-specific key userLocale_{userId}", () => {
        saveLocaleToStorage("abc", "fr");
        expect(store.has("userLocale_abc")).toBe(true);
    });

    it("isolates locale values between different users", () => {
        saveLocaleToStorage("user1", "es");
        saveLocaleToStorage("user2", "fr");
        expect(getLocaleFromStorage("user1")).toBe("es");
        expect(getLocaleFromStorage("user2")).toBe("fr");
    });
});

describe("detectLocale", () => {
    beforeEach(() => {
        store.clear();
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("returns stored locale when present in localStorage", () => {
        saveLocaleToStorage("user1", "es");
        const result = detectLocale("user1");
        expect(result).toBe("es");
    });

    it("falls back to detectBrowserLocale when no stored locale", () => {
        vi.mocked(detectBrowserLocale).mockReturnValue("fr");
        const result = detectLocale("user1");
        expect(result).toBe("fr");
        expect(detectBrowserLocale).toHaveBeenCalled();
    });

    it("falls back to 'en' when detectBrowserLocale returns 'en' (ultimate default)", () => {
        vi.mocked(detectBrowserLocale).mockReturnValue("en");
        const result = detectLocale("user1");
        expect(result).toBe("en");
    });
});
