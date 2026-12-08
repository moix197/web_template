import { describe, it, expect } from "vitest";
import { isSingleEmailAddress, parseEmailAddress } from "../helpers/emailAddress";

describe("isSingleEmailAddress", () => {
    it.each(["client@example.com", "first.last+tag@sub.example.co", "o'brien@example.ie", "a@localhost"])(
        "accepts %s",
        (address) => {
            expect(isSingleEmailAddress(address)).toBe(true);
        },
    );

    it.each([
        ["comma list", "me@a.com, third@b.com"],
        ["comma without space", "me@a.com,third@b.com"],
        ["semicolon list", "me@a.com;third@b.com"],
        ["whitespace", "me @a.com"],
        ["angle brackets", "<me@a.com>"],
        ["two @", "me@a.com@b.com"],
        ["no @", "me.example.com"],
        ["empty local part", "@a.com"],
        ["empty domain", "me@"],
        ["CR/LF", "me@a.com\r\nBcc: x@b.com"],
        ["NUL", "me@a.com\u0000"],
        ["DEL", "me\u007f@a.com"],
        ["quoted local part", '"a,b"@a.com'],
        ["domain dot run", "me@a..com"],
        ["too long", `${"a".repeat(64)}@${"b".repeat(190)}.com`],
        ["local part too long", `${"a".repeat(65)}@a.com`],
        ["empty", ""],
    ])("rejects %s", (_label, address) => {
        expect(isSingleEmailAddress(address)).toBe(false);
    });

    it("rejects non-strings", () => {
        expect(isSingleEmailAddress(undefined)).toBe(false);
        expect(isSingleEmailAddress({ email: "a@b.com" })).toBe(false);
    });

    it("rejects the multi-recipient address a crafted From header parses to", () => {
        const { email } = parseEmailAddress("X <me@a.com, third@b.com>");
        expect(email).toBe("me@a.com, third@b.com");
        expect(isSingleEmailAddress(email)).toBe(false);
    });
});
