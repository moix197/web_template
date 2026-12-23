import crypto from "crypto";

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

export {
    generateInviteToken,
    hashToken,
    timingSafeEqual,
    deriveEncryptionKey,
    encryptCredentials,
    decryptCredentials,
};
