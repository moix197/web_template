import { describe, it, expect, vi } from "vitest";
import { isLocaleObject } from "../isLocaleObject";
import { resolveConfigLocales } from "../resolveConfigLocales";
import * as tModule from "../t";

describe("isLocaleObject()", () => {
    it("returns true for { en: 'X', es: 'Y' }", () => {
        expect(isLocaleObject({ en: "X", es: "Y" })).toBe(true);
    });

    it("returns true for single known-locale key { en: 'X' }", () => {
        expect(isLocaleObject({ en: "X" })).toBe(true);
    });

    it("returns false for { iv: 'abc', ct: 'def' } (no known locale key)", () => {
        expect(isLocaleObject({ iv: "abc", ct: "def" })).toBe(false);
    });

    it("returns false for { name: 'X', value: 1 } (non-string value)", () => {
        expect(isLocaleObject({ name: "X", value: 1 })).toBe(false);
    });

    it("returns false for {} (empty object)", () => {
        expect(isLocaleObject({})).toBe(false);
    });

    it("returns false for { EN: 'X' } (uppercase key)", () => {
        expect(isLocaleObject({ EN: "X" })).toBe(false);
    });

    it("returns false for { en: 'X', nested: { a: 1 } } (non-string value)", () => {
        expect(isLocaleObject({ en: "X", nested: { a: 1 } })).toBe(false);
    });

    it("returns false for null", () => {
        expect(isLocaleObject(null)).toBe(false);
    });

    it("returns false for an array", () => {
        expect(isLocaleObject(["en", "es"])).toBe(false);
    });

    it("returns false for a string", () => {
        expect(isLocaleObject("en")).toBe(false);
    });
});

describe("resolveConfigLocales()", () => {
    it("passes plain strings through unchanged", () => {
        const configs = { category: { data: { label: "Name" } } };
        const result = resolveConfigLocales(configs, "es");
        expect(result).toEqual({ category: { data: { label: "Name" } } });
    });

    it("returns null nodes unchanged", () => {
        const configs = { category: { data: { optional: null } } };
        const result = resolveConfigLocales(configs, "en");
        expect(result).toEqual({ category: { data: { optional: null } } });
    });

    it("returns undefined nodes unchanged", () => {
        const configs = { category: { data: { optional: undefined } } };
        const result = resolveConfigLocales(configs, "en");
        expect(result).toEqual({ category: { data: { optional: undefined } } });
    });

    it("resolves locale object to matched locale", () => {
        const configs = {
            category: { data: { label: { en: "Name", es: "Nombre" } } },
        };
        const result = resolveConfigLocales(configs, "es");
        expect(result).toEqual({ category: { data: { label: "Nombre" } } });
    });

    it("resolves locale object with only en key to English string", () => {
        const configs = {
            category: { data: { label: { en: "Name" } } },
        };
        const result = resolveConfigLocales(configs, "en");
        expect(result).toEqual({ category: { data: { label: "Name" } } });
    });

    it("falls back to en when requested locale is missing", () => {
        const configs = {
            category: { data: { label: { en: "Name" } } },
        };
        const result = resolveConfigLocales(configs, "es");
        expect(result).toEqual({ category: { data: { label: "Name" } } });
    });

    it("returns empty string when neither locale nor en is present", () => {
        const configs = {
            category: { data: { label: { es: "Nombre" } } },
        };
        const result = resolveConfigLocales(configs, "fr");
        expect(result).toEqual({ category: { data: { label: "" } } });
    });

    it("resolves nested locale object 3 levels deep", () => {
        const configs = {
            category: {
                data: {
                    section: {
                        subsection: {
                            label: { en: "Deep", es: "Profundo" },
                        },
                    },
                },
            },
        };
        const result = resolveConfigLocales(configs, "es");
        expect(result).toEqual({
            category: {
                data: {
                    section: {
                        subsection: {
                            label: "Profundo",
                        },
                    },
                },
            },
        });
    });

    it("resolves each element in an array of locale objects", () => {
        const configs = {
            category: {
                fields: [
                    { label: { en: "First", es: "Primero" } },
                    { label: { en: "Second", es: "Segundo" } },
                ],
            },
        };
        const result = resolveConfigLocales(configs, "es");
        expect(result).toEqual({
            category: {
                fields: [
                    { label: "Primero" },
                    { label: "Segundo" },
                ],
            },
        });
    });

    it("preserves function values unchanged", () => {
        const iconFn = () => "icon";
        const configs = {
            category: { data: { icon: iconFn, label: "Name" } },
        };
        const result = resolveConfigLocales(configs, "en");
        expect((result as any).category.data.icon).toBe(iconFn);
    });

    it("leaves non-locale plain objects intact", () => {
        const configs = {
            category: { data: { meta: { name: "X", value: 123 } } },
        };
        const result = resolveConfigLocales(configs, "en");
        expect(result).toEqual({
            category: { data: { meta: { name: "X", value: 123 } } },
        });
    });

    it("preserves config with functions alongside locale objects", () => {
        const FaBox = () => "icon";
        const configs = {
            category: {
                data: {
                    label: { en: "A", es: "B" },
                    icon: FaBox,
                },
            },
        };
        const result = resolveConfigLocales(configs, "es");
        expect((result as any).category.data.label).toBe("B");
        expect((result as any).category.data.icon).toBe(FaBox);
    });

    it("preserves number and boolean primitives", () => {
        const configs = {
            category: { data: { count: 42, active: true } },
        };
        const result = resolveConfigLocales(configs, "en");
        expect(result).toEqual({
            category: { data: { count: 42, active: true } },
        });
    });

    it("delegates leaf resolution to translateString()", () => {
        const spy = vi.spyOn(tModule, "translateString");
        const localeObj = { en: "Test", es: "Prueba" };
        const configs = { category: { data: { label: localeObj } } };

        resolveConfigLocales(configs, "es");

        expect(spy).toHaveBeenCalledWith(localeObj, "es");
        spy.mockRestore();
    });
});
