import type { ValidationResponse } from "./ruleSchema";

/**
 * Validates that an object is safe to store in the database
 * Prevents: NoSQL injection, prototype pollution, DoS attacks
 *
 * @param value - The value to validate
 * @param maxDepth - Maximum nesting depth (default: 3)
 * @param currentDepth - Current recursion depth (internal use)
 * @param allowedKeys - Optional whitelist of allowed keys (future enhancement)
 * @param allowArrays - Accept arrays of safe values (for server-written, already sanitised payloads)
 */
function validateSafeObject(
    value: unknown,
    maxDepth = 3,
    currentDepth = 0,
    allowedKeys?: string[],
    allowArrays = false
): ValidationResponse {
    // Check recursion depth limit
    if (currentDepth > maxDepth) {
        return {
            err: true,
            message: `Object nesting too deep (max ${maxDepth} levels)`,
        };
    }

    // Ensure value is actually an object (not null, not array)
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return {
            err: true,
            message: "Value must be an object (not array, null, or primitive)",
        };
    }

    // Validate each key-value pair
    const entries: [string, unknown][] = Object.entries(value);
    for (const [key, val] of entries) {
        // SECURITY: Block MongoDB operators (NoSQL injection prevention)
        // Examples: $ne, $gt, $where, $regex, etc.
        if (key.startsWith("$")) {
            return {
                err: true,
                message: `Invalid key "${key}": MongoDB operators not allowed`,
            };
        }

        // SECURITY: Block dangerous internal properties
        // Examples: __proto__, __defineGetter__, etc.
        if (key.startsWith("__")) {
            return {
                err: true,
                message: `Invalid key "${key}": Double-underscore keys not allowed`,
            };
        }

        // SECURITY: Explicit prototype pollution check
        const dangerousKeys = ["__proto__", "constructor", "prototype"];
        if (dangerousKeys.includes(key)) {
            return {
                err: true,
                message: `Invalid key "${key}": Prototype pollution attempt blocked`,
            };
        }

        // OPTIONAL: Whitelist validation (future enhancement)
        // Can be used to only allow specific filter field names
        if (allowedKeys && !allowedKeys.includes(key)) {
            return {
                err: true,
                message: `Key "${key}" not in allowed list`,
            };
        }

        const valType = typeof val;

        // Allow safe primitive types
        if (
            valType === "string" ||
            valType === "number" ||
            valType === "boolean" ||
            val === null
        ) {
            continue;
        }

        // Allow nested objects (recursively validate) and, when enabled, arrays
        if (valType === "object" && (allowArrays || !Array.isArray(val))) {
            const nestedResult = Array.isArray(val)
                ? validateSafeArray(val, maxDepth, currentDepth + 1, allowedKeys)
                : validateSafeObject(
                      val,
                      maxDepth,
                      currentDepth + 1,
                      allowedKeys,
                      allowArrays
                  );
            if (nestedResult.err) {
                return nestedResult;
            }
            continue;
        }

        // Reject everything else (arrays, functions, symbols, undefined, etc.)
        return {
            err: true,
            message: `Invalid value type "${valType}" for key "${key}" (only primitives and nested objects allowed)`,
        };
    }

    // Final checks: size limit and JSON serializability
    try {
        const jsonString = JSON.stringify(value);

        // Prevent DoS attacks with huge objects
        if (jsonString.length > 10000) {
            return {
                err: true,
                message: "Object too large (max 10KB)",
            };
        }

        // Ensure object can be parsed back (catches edge cases)
        JSON.parse(jsonString);
    } catch (e) {
        return {
            err: true,
            message: "Object cannot be serialized to JSON",
        };
    }

    return {
        err: false,
    };
}

/** Array counterpart of validateSafeObject; only used when `allowArrays` is on. */
function validateSafeArray(
    items: unknown[],
    maxDepth: number,
    currentDepth: number,
    allowedKeys?: string[]
): ValidationResponse {
    if (currentDepth > maxDepth) {
        return {
            err: true,
            message: `Object nesting too deep (max ${maxDepth} levels)`,
        };
    }

    for (const item of items) {
        const itemType = typeof item;
        if (
            itemType === "string" ||
            itemType === "number" ||
            itemType === "boolean" ||
            item === null
        ) {
            continue;
        }

        const result =
            itemType === "object"
                ? Array.isArray(item)
                    ? validateSafeArray(item, maxDepth, currentDepth + 1, allowedKeys)
                    : validateSafeObject(item, maxDepth, currentDepth + 1, allowedKeys, true)
                : {
                      err: true,
                      message: `Invalid array item type "${itemType}"`,
                  };
        if (result.err) return result;
    }

    return { err: false };
}

export { validateSafeObject };
