/**
 * Secrets of a PWA bridge session (server only, node:crypto).
 *
 * - `pollSecret`: 256-bit, returned once to the client that created the
 *   bridge; only its SHA-256 is stored. Required to receive the result.
 * - `pairingCode`: 8 characters shown in the app that started the flow; the
 *   user types it on the browser confirm page. Proves the browser that signs
 *   in / consents belongs to the person holding the initiating app (a link
 *   cannot type it). Only its SHA-256 is stored; guesses are capped per bridge.
 */
import crypto from "node:crypto";
import { timingSafeEqual } from "@moix197/helpers";

// No 0/O/1/I: easy to read and type
export const PAIRING_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const PAIRING_CODE_LENGTH = 8;

const POLL_SECRET_PATTERN = /^[a-f0-9]{64}$/;
const PAIRING_CODE_PATTERN = new RegExp(`^[${PAIRING_CODE_ALPHABET}]{${PAIRING_CODE_LENGTH}}$`);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function generatePollSecret(): string {
    return crypto.randomBytes(32).toString("hex");
}

export function generatePairingCode(): string {
    let code = "";
    for (let i = 0; i < PAIRING_CODE_LENGTH; i++) {
        code += PAIRING_CODE_ALPHABET[crypto.randomInt(PAIRING_CODE_ALPHABET.length)];
    }
    return code;
}

export function hashBridgeSecret(value: string): string {
    return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

/** Constant-time check of `value` against a stored SHA-256 hex hash. */
export function bridgeSecretMatches(value: string, storedHash: unknown): boolean {
    if (typeof storedHash !== "string" || !storedHash) return false;
    return timingSafeEqual(hashBridgeSecret(value), storedHash);
}

/** Canonical pairing code from user input (case, spaces and dashes ignored), or null. */
export function normalizePairingCode(input: unknown): string | null {
    if (typeof input !== "string" || input.length > 32) return null;
    const code = input.toUpperCase().replace(/[\s-]/g, "");
    return PAIRING_CODE_PATTERN.test(code) ? code : null;
}

export function parsePollSecret(input: unknown): string | null {
    return typeof input === "string" && POLL_SECRET_PATTERN.test(input) ? input : null;
}

export function parseLoginSessionId(input: unknown): string | null {
    return typeof input === "string" && UUID_PATTERN.test(input) ? input : null;
}
