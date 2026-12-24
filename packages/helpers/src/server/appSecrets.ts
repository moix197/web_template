/**
 * Server-only accessor for every internal secret. An explicitly set env var
 * always wins (verbatim); only when it is unset (or empty/whitespace) is the
 * secret derived from `APP_SECRET` with HKDF-SHA256, one label per purpose.
 *
 * TWIN: `packages/realtime-server/src/appSecret.ts` holds a dependency-free
 * copy of `deriveAppSecret` + `isUsableAppSecret`. Any change to the
 * derivation must be made in both; identical known-answer tests pin both.
 *
 * Server-only: never re-export from a barrel and never import from a
 * "use client" file (a test enforces both). Import by deep path
 * `@moix197/helpers/src/server/appSecrets`. Getters return `undefined` in a
 * browser. Values are never logged.
 */
import { hkdfSync } from "node:crypto";

type SecretEnv = Readonly<Record<string, string | undefined>>;

export type InternalSecretName =
    | "WS_SECRET"
    | "CRON_SECRET"
    | "HEALTH_SECRET"
    | "EMAIL_INTEGRATION_STATE_SECRET";

export type SecretSource = {
    name: string;
    source: "explicit" | "derived" | "missing";
    /** Set only for derived entries. */
    value?: string;
};

const HKDF_SALT = "app-secret-v1";
const DERIVED_BYTES = 32;
const MIN_APP_SECRET_LENGTH = 32;
const MIN_DISTINCT_CHARS = 8;

const APP_SECRET_REJECTED_MESSAGE =
    "[secrets] APP_SECRET is set but rejected (needs >=32 chars and >=8 distinct characters); derived secrets are disabled";

const LABELS = {
    session: "auth-session",
    WS_SECRET: "ws",
    CRON_SECRET: "cron",
    HEALTH_SECRET: "health",
    EMAIL_INTEGRATION_STATE_SECRET: "email-integration-state",
    paymentKey: "payment-encryption-key",
    paymentSalt: "payment-encryption-salt",
    unsubscribeLink: "unsubscribe-link",
} as const;

let rejectedSecretLogged = false;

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

function isBrowser(): boolean {
    return typeof window !== "undefined";
}

/** The raw value when non-empty after trim (returned verbatim), else undefined. */
function explicitValue(env: SecretEnv, name: string): string | undefined {
    const raw = env[name];
    return raw && raw.trim() ? raw : undefined;
}

/** Usable `APP_SECRET`, or undefined; logs the rejection once per process (never the value). */
function usableAppSecret(env: SecretEnv): string | undefined {
    const raw = explicitValue(env, "APP_SECRET");
    if (!raw) return undefined;
    if (isUsableAppSecret(raw)) return raw;
    if (!rejectedSecretLogged) {
        rejectedSecretLogged = true;
        console.error(APP_SECRET_REJECTED_MESSAGE);
    }
    return undefined;
}

function isAppSecretRejected(env: SecretEnv): boolean {
    const raw = explicitValue(env, "APP_SECRET");
    return !!raw && !isUsableAppSecret(raw);
}

function derivedFor(env: SecretEnv, label: string): string | undefined {
    const appSecret = usableAppSecret(env);
    return appSecret ? deriveAppSecret(appSecret, label) : undefined;
}

/** Session (Auth.js JWE) secret: AUTH_SECRET → NEXTAUTH_SECRET → derived. */
export function getSessionSecret(env: SecretEnv = process.env): string | undefined {
    if (isBrowser()) return undefined;
    return explicitValue(env, "AUTH_SECRET")
        ?? explicitValue(env, "NEXTAUTH_SECRET")
        ?? derivedFor(env, LABELS.session);
}

/**
 * Explicit value, else derived. `CRON_SECRET` is never derived on Vercel:
 * Vercel Cron only sends an explicitly configured one.
 */
export function getInternalSecret(
    name: InternalSecretName,
    env: SecretEnv = process.env,
): string | undefined {
    if (isBrowser()) return undefined;
    const explicit = explicitValue(env, name);
    if (explicit) return explicit;
    if (name === "CRON_SECRET" && env.VERCEL) return undefined;
    return derivedFor(env, LABELS[name]);
}

/**
 * Key of the unsubscribe links in emails. It has no variable of its own: always
 * derived, from `APP_SECRET` or else from the session secret, which every
 * deployment has. A new value of that secret ends the links already sent.
 */
export function getUnsubscribeLinkKey(env: SecretEnv = process.env): string | undefined {
    if (isBrowser()) return undefined;
    const root = usableAppSecret(env) ?? getSessionSecret(env);
    return root ? deriveAppSecret(root, LABELS.unsubscribeLink) : undefined;
}

/** Both explicit → verbatim; both unset → derived; one half set → undefined (never mixed). */
export function getPaymentEncryptionKeys(
    env: SecretEnv = process.env,
): { key: string; salt: string } | undefined {
    if (isBrowser()) return undefined;
    const key = explicitValue(env, "PAYMENT_ENCRYPTION_KEY");
    const salt = explicitValue(env, "PAYMENT_ENCRYPTION_SALT");
    if (key && salt) return { key, salt };
    if (key || salt) return undefined;
    const derivedKey = derivedFor(env, LABELS.paymentKey);
    const derivedSalt = derivedFor(env, LABELS.paymentSalt);
    return derivedKey && derivedSalt ? { key: derivedKey, salt: derivedSalt } : undefined;
}

function sourceOf(name: string, explicit: boolean, derived: string | undefined): SecretSource {
    if (explicit) return { name, source: "explicit" };
    return derived ? { name, source: "derived", value: derived } : { name, source: "missing" };
}

function paymentSources(env: SecretEnv): SecretSource[] {
    const hasKey = !!explicitValue(env, "PAYMENT_ENCRYPTION_KEY");
    const hasSalt = !!explicitValue(env, "PAYMENT_ENCRYPTION_SALT");
    const derived = hasKey || hasSalt ? undefined : getPaymentEncryptionKeys(env);
    return [
        sourceOf("PAYMENT_ENCRYPTION_KEY", hasKey, derived?.key),
        sourceOf("PAYMENT_ENCRYPTION_SALT", hasSalt, derived?.salt),
    ];
}

/** Where each internal secret comes from; `value` only for derived ones. Session is listed as AUTH_SECRET. */
export function describeSecretSources(env: SecretEnv = process.env): SecretSource[] {
    if (isBrowser()) return [];
    const sessionExplicit = !!(explicitValue(env, "AUTH_SECRET") ?? explicitValue(env, "NEXTAUTH_SECRET"));
    const internal = (["WS_SECRET", "CRON_SECRET", "HEALTH_SECRET", "EMAIL_INTEGRATION_STATE_SECRET"] as const)
        .map((name) => sourceOf(name, !!explicitValue(env, name), getInternalSecret(name, env)));
    return [
        sourceOf("AUTH_SECRET", sessionExplicit, getSessionSecret(env)),
        ...internal,
        ...paymentSources(env),
    ];
}

type LogFn = (message: string) => void;

/** A rejected APP_SECRET derives nothing; checked first so this probe never logs the rejection. */
function isPaymentPairDerived(env: SecretEnv): boolean {
    if (isAppSecretRejected(env)) return false;
    const explicitHalf = explicitValue(env, "PAYMENT_ENCRYPTION_KEY") ?? explicitValue(env, "PAYMENT_ENCRYPTION_SALT");
    return !explicitHalf && getPaymentEncryptionKeys(env) !== undefined;
}

/**
 * Warns (never with values) when the payment/credential encryption pair is
 * derived from APP_SECRET, since rotating APP_SECRET would make stored
 * credentials undecryptable. `featureNames`: `undefined` → warn whenever the
 * pair is derived; `[]` → no feature uses it, no warning; otherwise the
 * warning names them. Returns whether it warned.
 */
export function warnIfDerivedEncryptionKeyInUse(
    featureNames?: readonly string[],
    env: SecretEnv = process.env,
    log: LogFn = console.warn,
): boolean {
    if (featureNames?.length === 0 || !isPaymentPairDerived(env)) return false;
    const usedBy = featureNames ? ` (used by ${featureNames.join(", ")})` : "";
    log(
        `[secrets] PAYMENT_ENCRYPTION_KEY/_SALT are derived from APP_SECRET${usedBy}. ` +
        "Stored credentials are encrypted with them: pin with `npm run secrets:print`; never change APP_SECRET.",
    );
    return true;
}

/**
 * Startup report: one error when APP_SECRET is set but rejected (marks it
 * logged, so the accessor does not repeat it) and the generic derived-key
 * warning. `derivedKeyWarning: false` skips only that warning (the caller
 * already logged a feature-named one); omitted → `true`.
 */
export function reportAppSecretStatus(
    env: SecretEnv = process.env,
    log: { error: LogFn; warn: LogFn } = console,
    opts: { derivedKeyWarning?: boolean } = {},
): void {
    if (isAppSecretRejected(env)) {
        rejectedSecretLogged = true;
        log.error(APP_SECRET_REJECTED_MESSAGE);
        return;
    }
    if (opts.derivedKeyWarning === false) return;
    warnIfDerivedEncryptionKeyInUse(undefined, env, log.warn);
}
