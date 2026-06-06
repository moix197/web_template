import { describe, it, expect } from "vitest";
import {
    isAbsoluteHttpUrl,
    resolvePaymentBaseUrl,
} from "../paymentRedirectUrl";

const THROW_MESSAGE =
    "Cannot resolve an absolute base URL for payment redirect (back_url). Set PAYMENTS_PUBLIC_BASE_URL to an absolute https URL.";

describe("isAbsoluteHttpUrl", () => {
    it("returns true for an absolute https URL", () => {
        expect(isAbsoluteHttpUrl("https://example.com")).toBe(true);
    });

    it("returns true for an absolute http localhost URL (local-dev)", () => {
        expect(isAbsoluteHttpUrl("http://localhost:3000")).toBe(true);
    });

    it("returns false for a relative path", () => {
        expect(isAbsoluteHttpUrl("/payments/success")).toBe(false);
    });

    it("returns false for an empty string", () => {
        expect(isAbsoluteHttpUrl("")).toBe(false);
    });

    it("returns false for a whitespace-only string", () => {
        expect(isAbsoluteHttpUrl("   ")).toBe(false);
    });

    it("returns false for garbage that is not a URL", () => {
        expect(isAbsoluteHttpUrl("not-a-url")).toBe(false);
    });

    it("returns false for an absolute URL with a non-http(s) scheme", () => {
        expect(isAbsoluteHttpUrl("ftp://example.com")).toBe(false);
    });
});

describe("resolvePaymentBaseUrl", () => {
    describe("precedence", () => {
        it("prefers override over all other candidates", () => {
            const result = resolvePaymentBaseUrl({
                override: "https://override.example.com",
                envUrl: "https://env.example.com",
                origin: "https://origin.example.com",
                forwardedProto: "https",
                host: "host.example.com",
            });
            expect(result).toBe("https://override.example.com");
        });

        it("prefers envUrl over origin and proto+host", () => {
            const result = resolvePaymentBaseUrl({
                envUrl: "https://env.example.com",
                origin: "https://origin.example.com",
                forwardedProto: "https",
                host: "host.example.com",
            });
            expect(result).toBe("https://env.example.com");
        });

        it("prefers origin over proto+host composite", () => {
            const result = resolvePaymentBaseUrl({
                origin: "https://origin.example.com",
                forwardedProto: "https",
                host: "host.example.com",
            });
            expect(result).toBe("https://origin.example.com");
        });

        it("falls back to the proto+host composite when it is the only candidate", () => {
            const result = resolvePaymentBaseUrl({
                forwardedProto: "https",
                host: "host.example.com",
            });
            expect(result).toBe("https://host.example.com");
        });
    });

    describe("trailing slash", () => {
        it("strips a trailing slash from the winning candidate", () => {
            const result = resolvePaymentBaseUrl({
                override: "https://example.com/",
            });
            expect(result).toBe("https://example.com");
        });

        it("leaves a candidate without a trailing slash unchanged", () => {
            const result = resolvePaymentBaseUrl({
                override: "https://example.com",
            });
            expect(result).toBe("https://example.com");
        });
    });

    it("accepts http://localhost:3000 (local-dev case)", () => {
        const result = resolvePaymentBaseUrl({
            origin: "http://localhost:3000",
        });
        expect(result).toBe("http://localhost:3000");
    });

    it("falls through an empty-string env var to the next candidate", () => {
        const result = resolvePaymentBaseUrl({
            override: "",
            envUrl: "",
            origin: "https://origin.example.com",
        });
        expect(result).toBe("https://origin.example.com");
    });

    it("falls through a relative-path override and uses the next valid candidate", () => {
        const result = resolvePaymentBaseUrl({
            override: "/payments/success",
            envUrl: "https://env.example.com",
        });
        expect(result).toBe("https://env.example.com");
    });

    it("falls through an ftp:// override and uses the next valid candidate", () => {
        const result = resolvePaymentBaseUrl({
            override: "ftp://example.com",
            envUrl: "https://env.example.com",
        });
        expect(result).toBe("https://env.example.com");
    });

    describe("proto+host composite skipping", () => {
        it("skips the composite when host is present but forwardedProto is absent", () => {
            expect(() =>
                resolvePaymentBaseUrl({ host: "host.example.com" }),
            ).toThrow(THROW_MESSAGE);
        });

        it("skips the composite when host is present but forwardedProto is empty", () => {
            expect(() =>
                resolvePaymentBaseUrl({
                    forwardedProto: "",
                    host: "host.example.com",
                }),
            ).toThrow(THROW_MESSAGE);
        });

        it("skips the composite when forwardedProto is present but host is absent", () => {
            expect(() =>
                resolvePaymentBaseUrl({ forwardedProto: "https" }),
            ).toThrow(THROW_MESSAGE);
        });
    });

    describe("throw on no valid candidate", () => {
        it("throws the documented message when all slots are undefined", () => {
            expect(() => resolvePaymentBaseUrl({})).toThrow(THROW_MESSAGE);
        });

        it("throws when origin is absent and host+forwardedProto are absent", () => {
            expect(() =>
                resolvePaymentBaseUrl({ override: "", envUrl: "" }),
            ).toThrow(THROW_MESSAGE);
        });
    });

    it("returns the only valid slot when all others are relative/empty", () => {
        const result = resolvePaymentBaseUrl({
            override: "/relative",
            envUrl: "",
            origin: "https://origin.example.com",
        });
        expect(result).toBe("https://origin.example.com");
    });
});
