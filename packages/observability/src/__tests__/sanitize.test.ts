import { describe, it, expect } from "vitest";
import {
    PII_STRIP_FIELDS,
    sanitizeObject,
    sanitizeWebhookPayload,
} from "../sanitize";

describe("PII_STRIP_FIELDS", () => {
    it("contains expected fields", () => {
        expect(PII_STRIP_FIELDS).toContain("email");
        expect(PII_STRIP_FIELDS).toContain("password");
        expect(PII_STRIP_FIELDS).toContain("token");
        expect(PII_STRIP_FIELDS).toContain("secret");
    });
});

describe("sanitizeObject", () => {
    it("redacts top-level PII fields", () => {
        const result = sanitizeObject({ email: "a@b.com", name: "Alice" }) as Record<string, unknown>;
        expect(result["email"]).toBe("[REDACTED]");
        expect(result["name"]).toBe("Alice");
    });

    it("redacts nested PII fields", () => {
        const result = sanitizeObject({
            user: { email: "a@b.com", role: "admin" },
        }) as Record<string, unknown>;
        const user = result["user"] as Record<string, unknown>;
        expect(user["email"]).toBe("[REDACTED]");
        expect(user["role"]).toBe("admin");
    });

    it("redacts PII fields inside arrays", () => {
        const result = sanitizeObject([
            { email: "a@b.com", name: "Alice" },
            { email: "b@c.com", name: "Bob" },
        ]) as Array<Record<string, unknown>>;
        expect(result[0]!["email"]).toBe("[REDACTED]");
        expect(result[0]!["name"]).toBe("Alice");
        expect(result[1]!["email"]).toBe("[REDACTED]");
    });

    it("merges extraFields with PII_STRIP_FIELDS", () => {
        const result = sanitizeObject(
            { name: "Alice", internalCode: "XYZ" },
            ["internalCode"],
        ) as Record<string, unknown>;
        expect(result["internalCode"]).toBe("[REDACTED]");
        expect(result["name"]).toBe("Alice");
    });

    it("passes through non-object primitives", () => {
        expect(sanitizeObject(42)).toBe(42);
        expect(sanitizeObject("hello")).toBe("hello");
        expect(sanitizeObject(true)).toBe(true);
    });

    it("passes through null", () => {
        expect(sanitizeObject(null)).toBeNull();
    });

    it("passes through undefined", () => {
        expect(sanitizeObject(undefined)).toBeUndefined();
    });

    it("passes through Date instances without redacting or recursing", () => {
        const date = new Date("2024-01-01");
        const result = sanitizeObject({ createdAt: date }) as Record<string, unknown>;
        expect(result["createdAt"]).toBe(date);
        expect(result["createdAt"]).toBeInstanceOf(Date);
    });

    it("redacts Buffer instances unconditionally", () => {
        const buf = Buffer.from("secret-data");
        const result = sanitizeObject({ data: buf }) as Record<string, unknown>;
        expect(result["data"]).toBe("[REDACTED]");
    });

    it("handles circular references without infinite loop, returns [CIRCULAR]", () => {
        const obj: Record<string, unknown> = { name: "Alice" };
        obj["self"] = obj;
        const result = sanitizeObject(obj) as Record<string, unknown>;
        expect(result["name"]).toBe("Alice");
        expect(result["self"]).toBe("[CIRCULAR]");
    });

    it("returns [FUNCTION] for function values", () => {
        const result = sanitizeObject({ fn: () => "hello" }) as Record<string, unknown>;
        expect(result["fn"]).toBe("[FUNCTION]");
    });

    it("is non-mutating — input object is unchanged after call", () => {
        const input = { email: "a@b.com", name: "Alice" };
        const copy = { ...input };
        sanitizeObject(input);
        expect(input).toEqual(copy);
    });

    it("handles deeply nested arrays and objects", () => {
        const result = sanitizeObject({
            level1: {
                level2: [{ password: "secret", value: 42 }],
            },
        }) as Record<string, unknown>;
        const lvl2 = ((result["level1"] as Record<string, unknown>)["level2"] as Array<Record<string, unknown>>);
        expect(lvl2[0]!["password"]).toBe("[REDACTED]");
        expect(lvl2[0]!["value"]).toBe(42);
    });
});

describe("sanitizeWebhookPayload", () => {
    it("strips amount.value", () => {
        const payload = {
            event: "PAYMENT.CAPTURE.COMPLETED",
            amount: { value: "99.99", currency_code: "USD" },
        };
        const result = sanitizeWebhookPayload(payload) as Record<string, unknown>;
        const amount = result["amount"] as Record<string, unknown>;
        expect(amount["value"]).toBeUndefined();
        expect(amount["currency_code"]).toBe("USD");
    });

    it("strips resource.id", () => {
        const payload = {
            resource: { id: "RESOURCE-123", status: "COMPLETED" },
        };
        const result = sanitizeWebhookPayload(payload) as Record<string, unknown>;
        const resource = result["resource"] as Record<string, unknown>;
        expect(resource["id"]).toBeUndefined();
        expect(resource["status"]).toBe("COMPLETED");
    });

    it("strips billing_agreement_id", () => {
        const payload = { billing_agreement_id: "BA-123", event: "checkout" };
        const result = sanitizeWebhookPayload(payload) as Record<string, unknown>;
        expect(result["billing_agreement_id"]).toBeUndefined();
        expect(result["event"]).toBe("checkout");
    });

    it("strips billing_token", () => {
        const payload = { billing_token: "TOKEN-ABC", event: "checkout" };
        const result = sanitizeWebhookPayload(payload) as Record<string, unknown>;
        expect(result["billing_token"]).toBeUndefined();
        expect(result["event"]).toBe("checkout");
    });

    it("preserves unrelated keys", () => {
        const payload = {
            event_type: "CHECKOUT.ORDER.APPROVED",
            create_time: "2024-01-01T00:00:00Z",
            resource_type: "checkout-order",
        };
        const result = sanitizeWebhookPayload(payload) as Record<string, unknown>;
        expect(result["event_type"]).toBe("CHECKOUT.ORDER.APPROVED");
        expect(result["create_time"]).toBe("2024-01-01T00:00:00Z");
        expect(result["resource_type"]).toBe("checkout-order");
    });

    it("also applies standard PII redaction (email in payload)", () => {
        const payload = { email: "buyer@example.com", event: "sale" };
        const result = sanitizeWebhookPayload(payload) as Record<string, unknown>;
        expect(result["email"]).toBe("[REDACTED]");
    });

    it("handles non-object payload gracefully", () => {
        expect(sanitizeWebhookPayload(null)).toBeNull();
        expect(sanitizeWebhookPayload("string")).toBe("string");
        expect(sanitizeWebhookPayload(42)).toBe(42);
    });
});
