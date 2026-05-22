/**
 * Pure PII sanitization utilities — no Node.js dependencies.
 * Safe to import from client-side code.
 */

export const PII_STRIP_FIELDS: string[] = [
    "email",
    "password",
    "token",
    "secret",
    "ssn",
    "phone",
    "creditCard",
    "cardNumber",
    "cvv",
    "pan",
];

/**
 * Recursively walk `obj` and replace any key whose name is in
 * `[...PII_STRIP_FIELDS, ...(extraFields ?? [])]` with `"[REDACTED]"`.
 *
 * Non-mutating: always returns a new object/array; input is never modified.
 *
 * Special cases:
 * - `null`          → returned as-is
 * - `Date` instance → returned as-is (not recursed)
 * - `Buffer`        → returned as `"[REDACTED]"` unconditionally
 * - function        → returned as `"[FUNCTION]"`
 * - circular ref    → detected via WeakSet, returned as `"[CIRCULAR]"`
 * - primitive       → returned as-is
 */
export function sanitizeObject(
    obj: unknown,
    extraFields?: string[],
    _seen: WeakSet<object> = new WeakSet(),
): unknown {
    const fieldsToStrip = new Set([...PII_STRIP_FIELDS, ...(extraFields ?? [])]);

    return walk(obj, fieldsToStrip, _seen);
}

function walk(
    value: unknown,
    fieldsToStrip: Set<string>,
    seen: WeakSet<object>,
): unknown {
    // Primitives and null pass through unchanged
    if (value === null || value === undefined) return value;
    if (typeof value === "function") return "[FUNCTION]";
    if (typeof value !== "object") return value;

    // Buffer → always redact
    if (typeof Buffer !== "undefined" && value instanceof Buffer) {
        return "[REDACTED]";
    }

    // Date → pass through without recursion
    if (value instanceof Date) return value;

    // Circular reference detection
    if (seen.has(value)) return "[CIRCULAR]";
    seen.add(value);

    // Array
    if (Array.isArray(value)) {
        const result = value.map((item) => walk(item, fieldsToStrip, seen));
        seen.delete(value);
        return result;
    }

    // Plain object
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        if (fieldsToStrip.has(key)) {
            result[key] = "[REDACTED]";
        } else {
            result[key] = walk(val, fieldsToStrip, seen);
        }
    }
    seen.delete(value);
    return result;
}

/**
 * Sanitize a webhook payload by running `sanitizeObject` first, then
 * additionally stripping known payment-sensitive fields:
 * - `amount.value`
 * - `resource.id`
 * - `billing_agreement_id`
 * - `billing_token`
 */
export function sanitizeWebhookPayload(payload: unknown): unknown {
    const sanitized = sanitizeObject(payload);

    if (sanitized === null || typeof sanitized !== "object" || Array.isArray(sanitized)) {
        return sanitized;
    }

    const result = { ...(sanitized as Record<string, unknown>) };

    if (
        result["amount"] !== null &&
        typeof result["amount"] === "object" &&
        !Array.isArray(result["amount"])
    ) {
        const amount = { ...(result["amount"] as Record<string, unknown>) };
        delete amount["value"];
        result["amount"] = amount;
    }

    if (
        result["resource"] !== null &&
        typeof result["resource"] === "object" &&
        !Array.isArray(result["resource"])
    ) {
        const resource = { ...(result["resource"] as Record<string, unknown>) };
        delete resource["id"];
        result["resource"] = resource;
    }

    delete result["billing_agreement_id"];
    delete result["billing_token"];

    return result;
}
