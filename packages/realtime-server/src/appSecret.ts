/**
 * TWIN of `packages/helpers/src/server/appSecrets.ts`; any change must be made
 * in both; pinned by identical KAT tests in both packages.
 *
 * Dependency-free copy of `deriveAppSecret` + `isUsableAppSecret`, because
 * realtime-server builds standalone (rootDir: src) and cannot import
 * workspace packages. Secret values are never logged or put in errors.
 */
import { hkdfSync } from "node:crypto";
import { requireWsSecret } from "./security.js";

type SecretEnv = Readonly<Record<string, string | undefined>>;

const HKDF_SALT = "app-secret-v1";
const DERIVED_BYTES = 32;
const MIN_APP_SECRET_LENGTH = 32;
const MIN_DISTINCT_CHARS = 8;
const WS_LABEL = "ws";

/** HKDF-SHA256(ikm = trimmed secret, salt "app-secret-v1", info = label) → 64 lowercase hex chars. */
export function deriveAppSecret(appSecret: string, label: string): string {
    const ikm = Buffer.from(appSecret.trim(), "utf8");
    const okm = hkdfSync("sha256", ikm, Buffer.from(HKDF_SALT, "utf8"), Buffer.from(label, "utf8"), DERIVED_BYTES);
    return Buffer.from(okm).toString("hex");
}

/** At least 32 chars and 8 distinct characters after trim. */
export function isUsableAppSecret(raw: string | undefined): boolean {
    const value = raw?.trim() ?? "";
    return value.length >= MIN_APP_SECRET_LENGTH && new Set(value).size >= MIN_DISTINCT_CHARS;
}

/**
 * WS_SECRET for the realtime server, agreeing with the app's
 * `getInternalSecret("WS_SECRET")`: an explicit `WS_SECRET` goes through
 * `requireWsSecret` (a weak one throws, no fallback); when unset, it is
 * derived from a usable `APP_SECRET`; otherwise throws (fail closed).
 */
export function resolveWsSecret(env: SecretEnv): string {
    if (env.WS_SECRET?.trim()) return requireWsSecret(env.WS_SECRET);
    const appSecret = env.APP_SECRET;
    if (!appSecret?.trim()) return requireWsSecret(undefined);
    if (!isUsableAppSecret(appSecret)) {
        throw new Error(
            "WS_SECRET is unset and APP_SECRET is set but rejected (needs >=32 chars and >=8 distinct characters)"
        );
    }
    return deriveAppSecret(appSecret, WS_LABEL);
}
