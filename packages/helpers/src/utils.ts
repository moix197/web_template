import crypto from "crypto";

function slugify(input: string): string {
    return input
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-");
}

function getByPath(source: any, path: string) {
    if (!source || typeof path !== "string") return undefined;
    return path
        .split(".")
        .reduce(
            (acc: any, key: string) => (acc == null ? acc : acc[key]),
            source
        );
}

function setNestedValue(obj: any, path: string, value: any): void {
    if (!obj || typeof path !== "string") return;

    const keys = path.split(".");
    const lastKey = keys.pop();

    if (!lastKey) return;

    // Navigate to the parent object, creating nested objects as needed
    let current = obj;
    for (const key of keys) {
        if (current[key] === null || current[key] === undefined) {
            current[key] = {};
        }
        current = current[key];
    }

    // Set the value at the final key
    current[lastKey] = value;
}

function flattenUpdateObject(obj: any, prefix = ""): Record<string, any> {
    const flattened: Record<string, any> = {};

    for (const key in obj) {
        if (obj.hasOwnProperty(key)) {
            const value = obj[key];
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

function getNestedValue(obj: any, path: string) {
    if (!path || path.indexOf(".") === -1) return obj?.[path];
    return path.split(".").reduce((acc, key) => acc?.[key], obj);
}

function checkIfMongooseObjAndReturnIt(values: any) {
    // heuristic: Mongoose docs have .toObject()
    return values && typeof values.toObject === "function"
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

function isObject(objValue: any) {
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
            : Buffer.from(key as any, "hex");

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
        const parts = encryptedData.split(":");
        if (parts.length !== 3) {
            throw new Error("Invalid encrypted data format");
        }

        const iv = Buffer.from(parts[0], "hex");
        const authTag = Buffer.from(parts[1], "hex");
        const encrypted = parts[2];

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

function isEncrypted(data: any): boolean {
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
function setLocalStorage(key: string, value: any): boolean {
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
function getLocalStorage<T = any>(key: string, defaultValue?: T): T | null {
    if (typeof window === "undefined") return defaultValue ?? null;

    try {
        const item = window.localStorage.getItem(key);
        if (item === null) return defaultValue ?? null;

        return JSON.parse(item) as T;
    } catch (error) {
        console.error(`Failed to get localStorage key "${key}":`, error);
        return defaultValue ?? null;
    }
}

export {
    slugify,
    getByPath,
    getNestedValue,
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
};
