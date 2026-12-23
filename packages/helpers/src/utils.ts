import crypto from "crypto";
import { asIndexable, readProperty } from "./propertyAccess";

function slugify(input: string): string {
    return input
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-");
}

function sanitizeFileName(fileName: string): string {
    const lastDot = fileName.lastIndexOf(".");

    function sanitizePart(part: string): string {
        return part
            .normalize("NFD")                 // decompose é → e + combining mark
            .replace(/[\u0300-\u036f]/g, "")  // strip accent combining marks
            .replace(/\s+/g, "_")             // spaces → underscores
            .replace(/[^a-zA-Z0-9_\-]/g, "") // remove parentheses and other special chars
            .replace(/_+/g, "_");             // collapse consecutive underscores
    }

    if (lastDot === -1) {
        return sanitizePart(fileName);
    }
    const name = sanitizePart(fileName.slice(0, lastDot));
    const ext = fileName.slice(lastDot); // preserve extension as-is (.pdf, .jpg, etc.)
    return name + ext;
}

/** Reads `path` ("a.b", "items.*.id") from `source`; `unknown` result. */
function getByPathStrict(source: unknown, path: string | undefined): unknown {
    if (!source || typeof path !== "string") return undefined;

    const keys = path.split(".");
    let current: unknown = source;

    for (const [i, key] of keys.entries()) {
        if (key === "*") {
            // Wildcard: current must be an array
            if (!Array.isArray(current)) {
                return undefined;
            }

            // If this is the last key, return the array itself
            if (i === keys.length - 1) {
                return current;
            }

            // Otherwise, extract the remaining path from each array element
            const remainingPath = keys.slice(i + 1).join(".");
            const results: unknown[] = [];

            for (const item of current) {
                const value = getByPathStrict(item, remainingPath);
                if (value !== undefined) {
                    // If nested result is also an array, flatten it
                    if (Array.isArray(value)) {
                        results.push(...value);
                    } else {
                        results.push(value);
                    }
                }
            }

            return results.length > 0 ? results : undefined;
        }

        // Normal key access
        if (current == null) {
            return undefined;
        }
        current = readProperty(current, key);
    }

    return current;
}

/** Alias of `getByPathStrict` (kept for existing callers); `unknown` result. */
function getByPath(source: unknown, path: string | undefined): unknown {
    return getByPathStrict(source, path);
}

function setNestedValue(
    obj: object | null | undefined,
    path: string,
    value: unknown
): void {
    if (!obj || typeof path !== "string") return;

    const keys = path.split(".");
    const lastKey = keys.pop();

    if (!lastKey) return;

    // Navigate to the parent object, creating nested objects as needed
    let current = asIndexable(obj);
    for (const key of keys) {
        const next = current[key];
        if (next === null || typeof next !== "object") {
            const created: Record<string, unknown> = {};
            current[key] = created;
            current = created;
        } else {
            current = asIndexable(next);
        }
    }

    // Set the value at the final key
    current[lastKey] = value;
}

function flattenUpdateObject(
    obj: object | null | undefined,
    prefix = ""
): Record<string, unknown> {
    const flattened: Record<string, unknown> = {};

    for (const key in obj) {
        if (obj.hasOwnProperty(key)) {
            const value = asIndexable(obj)[key];
            const newKey = prefix ? `${prefix}.${key}` : key;

            // If value is a plain object (not null, not array, not Date, not special objects)
            if (
                value &&
                typeof value === "object" &&
                !Array.isArray(value) &&
                !(value instanceof Date) &&
                value.constructor === Object
            ) {
                // Recursively flatten nested object
                Object.assign(flattened, flattenUpdateObject(value, newKey));
            } else {
                // Direct assignment for primitive values, arrays, dates, etc.
                flattened[newKey] = value;
            }
        }
    }

    return flattened;
}

/** Reads a dotted `path` (no wildcards) from `obj`; `unknown` result. */
function getNestedValueStrict(obj: unknown, path: string): unknown {
    if (!path || path.indexOf(".") === -1) return readProperty(obj, path);
    return path
        .split(".")
        .reduce<unknown>((acc, key) => readProperty(acc, key), obj);
}

/** Alias of `getNestedValueStrict` (kept for existing callers); `unknown` result. */
function getNestedValue(obj: unknown, path: string): unknown {
    return getNestedValueStrict(obj, path);
}

function checkIfMongooseObjAndReturnIt<T extends object>(values: T): T {
    // heuristic: Mongoose docs have .toObject()
    return values && typeof readProperty(values, "toObject") === "function"
        ? values // keep the document as-is
        : { ...values }; // safe to clone plain objects
}

function generateInviteToken(): { token: string; tokenHash: string } {
    const token = crypto.randomBytes(32).toString("hex"); // 64 chars
    const tokenHash = hashToken(token);
    return { token, tokenHash };
}
function hashToken(token: string) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

function timingSafeEqual(a: string, b: string) {
    const A = Buffer.from(a);
    const B = Buffer.from(b);
    return A.length === B.length && crypto.timingSafeEqual(A, B);
}

function isObject(objValue: unknown) {
    return (
        objValue &&
        typeof objValue === "object" &&
        objValue.constructor === Object
    );
}

// Encryption utilities for sensitive data
function deriveEncryptionKey(
    masterKey: string,
    salt: string,
    tenantId?: string
): Buffer {
    const saltWithTenant = tenantId ? `${salt}_${tenantId}` : salt;
    return crypto.pbkdf2Sync(masterKey, saltWithTenant, 100000, 32, "sha256");
}

function encryptCredentials(
    credentials: object,
    masterKey: string,
    salt: string,
    tenantId?: string
): string {
    if (!credentials || Object.keys(credentials).length === 0) return "";

    try {
        const key = deriveEncryptionKey(masterKey, salt, tenantId);
        const iv = crypto.randomBytes(12); // 96-bit IV for GCM

        // ensure Buffer key (if deriveEncryptionKey returns hex string)
        const keyBuf = Buffer.isBuffer(key)
            ? key
            : Buffer.from(String(key), "hex");

        const cipher = crypto.createCipheriv("aes-256-gcm", keyBuf, iv);
        cipher.setAAD(Buffer.from(tenantId || "default"));

        const credentialsString = JSON.stringify(credentials);
        let encrypted = cipher.update(credentialsString, "utf8", "hex");
        encrypted += cipher.final("hex");

        const authTag = cipher.getAuthTag();

        return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted}`;
    } catch (error) {
        console.error("Encryption error:", error);
        throw new Error("Failed to encrypt credentials");
    }
}

function decryptCredentials(
    encryptedData: string,
    masterKey: string,
    salt: string,
    tenantId?: string
): object {
    if (!encryptedData || encryptedData.trim() === "") {
        return {};
    }

    try {
        const [ivHex, authTagHex, encrypted, ...rest] = encryptedData.split(":");
        if (
            ivHex === undefined ||
            authTagHex === undefined ||
            encrypted === undefined ||
            rest.length > 0
        ) {
            throw new Error("Invalid encrypted data format");
        }

        const iv = Buffer.from(ivHex, "hex");
        const authTag = Buffer.from(authTagHex, "hex");

        const key = deriveEncryptionKey(masterKey, salt, tenantId);
        const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
        decipher.setAAD(Buffer.from(tenantId || "default"));
        decipher.setAuthTag(authTag);

        let decrypted = decipher.update(encrypted, "hex", "utf8");
        decrypted += decipher.final("utf8");

        return JSON.parse(decrypted);
    } catch (error) {
        console.error("Decryption error:", error);
        // Return empty object if decryption fails - allows graceful degradation
        return {};
    }
}

function isEncrypted(data: unknown): boolean {
    return (
        typeof data === "string" &&
        data.includes(":") &&
        data.split(":").length === 3
    );
}

/**
 * Safely stores data in localStorage with JSON serialization
 * @param key - The localStorage key
 * @param value - The value to store (will be JSON stringified)
 * @returns boolean - true if successful, false if failed
 */
function setLocalStorage(key: string, value: unknown): boolean {
    if (typeof window === "undefined") return false;

    try {
        const serializedValue = JSON.stringify(value);
        window.localStorage.setItem(key, serializedValue);
        return true;
    } catch (error) {
        console.error(`Failed to set localStorage key "${key}":`, error);
        return false;
    }
}

/**
 * Safely retrieves data from localStorage with JSON parsing
 * @param key - The localStorage key
 * @param defaultValue - Optional default value if key doesn't exist or parsing fails
 * @returns The parsed value or defaultValue
 */
function getLocalStorage<T = unknown>(
    key: string,
    defaultValue?: T | null
): T | null {
    if (typeof window === "undefined") return defaultValue ?? null;

    try {
        const item = window.localStorage.getItem(key);
        if (item === null) return defaultValue ?? null;

        // Unchecked: caller-asserted T; ~15 callers across apps/packages pass T explicitly.
        const parsed: unknown = JSON.parse(item);
        return parsed as T;
    } catch {
        // parse failure — return default silently (raw/legacy value)
        return defaultValue ?? null;
    }
}

/**
 * Parse date string to Date object
 * Supports multiple formats: MM/DD/YYYY, DD-MM-YYYY, YYYY-MM-DD, etc.
 * @param dateStr - Date string to parse
 * @returns Date object or null if parsing fails
 */
function parseDate(dateStr: string): Date | null {
    if (!dateStr) return null;

    // Try standard Date parsing first
    const date = new Date(dateStr);
    if (!isNaN(date.getTime())) {
        return date;
    }

    // Try common formats
    const formats = [
        /(\d{2})\/(\d{2})\/(\d{4})/, // MM/DD/YYYY or DD/MM/YYYY
        /(\d{4})-(\d{2})-(\d{2})/, // YYYY-MM-DD
        /(\d{2})-(\d{2})-(\d{4})/, // DD-MM-YYYY or MM-DD-YYYY
    ];

    for (const format of formats) {
        const match = dateStr.match(format);
        if (match) {
            // Try to determine date format context
            const [, a, b, c] = match;
            // Every format has three capture groups, so all are set on a match.
            if (a === undefined || b === undefined || c === undefined) continue;

            // If year is first (YYYY-MM-DD)
            if (c.length === 2 || parseInt(a) > 31) {
                const parsed = new Date(`${a}-${b}-${c}`);
                if (!isNaN(parsed.getTime())) return parsed;
            }

            // Try MM/DD/YYYY
            const parsed1 = new Date(`${c}-${a}-${b}`);
            if (!isNaN(parsed1.getTime())) return parsed1;

            // Try DD/MM/YYYY
            const parsed2 = new Date(`${c}-${b}-${a}`);
            if (!isNaN(parsed2.getTime())) return parsed2;
        }
    }

    return null;
}

/**
 * Parse number string to number
 * Handles currency symbols, commas, etc.
 * @param numStr - Number string to parse (e.g., "$1,234.56")
 * @returns Number or null if parsing fails
 */
function parseNumber(numStr: string): number | null {
    if (!numStr) return null;

    // Remove currency symbols and commas
    const cleaned = numStr.replace(/[$,£€¥]/g, "").trim();
    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
}

/**
 * Interpolate string template with data values
 * Replaces {field.path} placeholders with actual values from data object
 * @param template - String template with {field} placeholders
 * @param data - Data object to extract values from
 * @returns Interpolated string
 */
function interpolateString(
    template: string | null | undefined,
    data: object
): string {
    if (!template) return "";

    return template.replace(/\{([^}]+)\}/g, (match: string, path: string) => {
        const value = getByPathStrict(data, path.trim());
        return value !== undefined ? String(value) : match;
    });
}

export {
    slugify,
    sanitizeFileName,
    getByPath,
    getByPathStrict,
    getNestedValue,
    getNestedValueStrict,
    setNestedValue,
    flattenUpdateObject,
    checkIfMongooseObjAndReturnIt,
    generateInviteToken,
    hashToken,
    timingSafeEqual,
    isObject,
    deriveEncryptionKey,
    encryptCredentials,
    decryptCredentials,
    isEncrypted,
    setLocalStorage,
    getLocalStorage,
    parseDate,
    parseNumber,
    interpolateString,
};
