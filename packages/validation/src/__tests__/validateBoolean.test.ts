import { describe, it, expect } from "vitest";
import { validateBoolean } from "../utils/formTyping";

describe("validateBoolean", () => {
    it("accepts true", () => {
        expect(validateBoolean(true)).toEqual({ err: false });
    });

    it("accepts false", () => {
        expect(validateBoolean(false)).toEqual({ err: false });
    });

    it('accepts "true"', () => {
        expect(validateBoolean("true")).toEqual({ err: false });
    });

    it('accepts "false"', () => {
        expect(validateBoolean("false")).toEqual({ err: false });
    });

    it('rejects "yes"', () => {
        expect(validateBoolean("yes").err).toBe(true);
    });

    it('rejects "on"', () => {
        expect(validateBoolean("on").err).toBe(true);
    });

    it("rejects 0", () => {
        expect(validateBoolean(0).err).toBe(true);
    });

    it("rejects 1", () => {
        expect(validateBoolean(1).err).toBe(true);
    });

    it("rejects empty string", () => {
        expect(validateBoolean("").err).toBe(true);
    });

    it("rejects null", () => {
        expect(validateBoolean(null).err).toBe(true);
    });

    it("rejects undefined", () => {
        expect(validateBoolean(undefined).err).toBe(true);
    });

    it("rejects object", () => {
        expect(validateBoolean({}).err).toBe(true);
    });
});
