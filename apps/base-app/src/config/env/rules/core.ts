/**
 * Core "required always" rules plus the Vercel-mode rules.
 * ERROR (via `prodError`) only for the rollout-rule conditions that already
 * break startup or sign-in today, plus published placeholder secrets (anyone can
 * forge sessions with one); everything else is a warning.
 */
import { z } from "zod";
import {
    anySet,
    defineEnvRule,
    isSet,
    matchesSchema,
    prodError,
    secretOk,
    type EnvIssue,
    type EnvRule,
} from "../ruleKit";

const MIN_EXPLICIT_SESSION_SECRET = 16;
const MONGO_URI = z.string().trim().regex(/^mongodb(\+srv)?:\/\//);
const EXPLICIT_SESSION_SECRET = z.string().min(MIN_EXPLICIT_SESSION_SECRET);
const SES_TRIPLE = ["AWS_SES_ACCESS_KEY_ID", "AWS_SES_SECRET_ACCESS_KEY", "AWS_SES_REGION"] as const;
const AUTH_URL_NAMES = ["NEXTAUTH_URL", "AUTH_URL", "NEXT_PUBLIC_APP_URL"] as const;
const SESSION_SECRET_NAMES = ["AUTH_SECRET", "NEXTAUTH_SECRET", "APP_SECRET"] as const;

const dbConnString = defineEnvRule({
    id: "db-conn-string",
    check(ctx) {
        if (matchesSchema(ctx.env, "DB_CONN_STRING", MONGO_URI)) return [];
        return [{
            rule: "db-conn-string",
            severity: prodError(ctx),
            names: ["DB_CONN_STRING"],
            message: "missing or not a mongodb:// or mongodb+srv:// URI; no database connection is possible",
        }];
    },
});

const dbName = defineEnvRule({
    id: "db-name",
    check(ctx) {
        if (isSet(ctx.env, "DB_NAME")) return [];
        return [{
            rule: "db-name",
            severity: prodError(ctx),
            names: ["DB_NAME"],
            message: "missing; the first database use throws",
        }];
    },
});

const sessionSecret = defineEnvRule({
    id: "session-secret",
    check(ctx) {
        const { env } = ctx;
        if (!secretOk(ctx, "AUTH_SECRET") && !secretOk(ctx, "NEXTAUTH_SECRET")) {
            return [{
                rule: "session-secret",
                severity: prodError(ctx),
                names: SESSION_SECRET_NAMES,
                message: "no session secret: set AUTH_SECRET, NEXTAUTH_SECRET or a usable APP_SECRET; sign-in is impossible",
            }];
        }
        // AUTH_SECRET wins over NEXTAUTH_SECRET at the read site
        const explicitName = isSet(env, "AUTH_SECRET") ? "AUTH_SECRET" : isSet(env, "NEXTAUTH_SECRET") ? "NEXTAUTH_SECRET" : null;
        if (explicitName && !matchesSchema(env, explicitName, EXPLICIT_SESSION_SECRET)) {
            return [{
                rule: "session-secret",
                severity: "warn",
                names: [explicitName],
                message: `shorter than ${MIN_EXPLICIT_SESSION_SECRET} characters; use a longer random value`,
            }];
        }
        return [];
    },
});

/** Every internal secret an explicit value of which beats the one derived from `APP_SECRET`. */
const SECRET_NAMES = [
    ...SESSION_SECRET_NAMES,
    "PAYMENT_ENCRYPTION_KEY",
    "PAYMENT_ENCRYPTION_SALT",
    "EMAIL_ENCRYPTION_KEY",
    "EMAIL_ENCRYPTION_SALT",
    "EMAIL_INTEGRATION_STATE_SECRET",
    "WS_SECRET",
    "CRON_SECRET",
    "HEALTH_SECRET",
] as const;

/**
 * Documentation placeholders ("your_nextauth_secret", "your-256-bit-key",
 * "change-me", "<openssl rand -hex 32>"), matched by shape so a new example
 * value is covered too, and the repeated 0-f sequence the tests and plans use as
 * APP_SECRET. Real random values never look like this.
 */
const PLACEHOLDER_SECRET =
    /^<[^>]*>|^(0123456789abcdef)+$|^(your|insert|enter|replace|change)[-_ ]|change[-_ ]?(me|this|it)|replace[-_ ]?(me|this|it|with)|placeholder/i;

const placeholderSecrets = defineEnvRule({
    id: "placeholder-secret",
    check(ctx) {
        const names = SECRET_NAMES.filter((name) => PLACEHOLDER_SECRET.test(ctx.env[name]?.trim() ?? ""));
        if (names.length === 0) return [];
        return [{
            rule: "placeholder-secret",
            severity: prodError(ctx),
            names,
            message: "still the published example value, which anyone can use to forge sessions or decrypt credentials; set a random value (openssl rand -hex 32) or remove it to derive it from APP_SECRET",
        }];
    },
});

const mailTransport = defineEnvRule({
    id: "mail-transport",
    check(ctx) {
        const { env } = ctx;
        if (isSet(env, "SMTP_URL") || SES_TRIPLE.every((name) => isSet(env, name))) return [];
        const googleSignIn = isSet(env, "GOOGLE_CLIENT_ID") && isSet(env, "GOOGLE_CLIENT_SECRET");
        const names = ["SMTP_URL", ...SES_TRIPLE];
        if (googleSignIn) {
            return [{
                rule: "mail-transport",
                severity: "warn",
                names,
                message: "no mail transport; invites and lapse emails will not be sent",
            }];
        }
        return [{
            rule: "mail-transport",
            severity: prodError(ctx),
            names,
            message: "no mail transport and no Google sign-in; magic-link sign-in needs mail. Set SMTP_URL or the AWS_SES_* triple",
        }];
    },
});

const emailFrom = defineEnvRule({
    id: "email-from",
    check({ env }) {
        if (isSet(env, "EMAIL_FROM")) return [];
        return [{ rule: "email-from", severity: "warn", names: ["EMAIL_FROM"], message: "missing; outgoing mail has no sender address" }];
    },
});

const authUrl = defineEnvRule({
    id: "auth-url",
    check({ env }) {
        if (anySet(env, AUTH_URL_NAMES)) return [];
        return [{
            rule: "auth-url",
            severity: "warn",
            names: AUTH_URL_NAMES,
            message: "none set; magic links and same-origin checks fall back to localhost",
        }];
    },
});

const paymentEncryptionPair = defineEnvRule({
    id: "payment-encryption-pair",
    check(ctx) {
        const { env } = ctx;
        const names = ["PAYMENT_ENCRYPTION_KEY", "PAYMENT_ENCRYPTION_SALT"] as const;
        const key = isSet(env, names[0]);
        const salt = isSet(env, names[1]);
        if (key && salt) return [];
        if (key !== salt) {
            return [{ rule: "payment-encryption-pair", severity: "warn", names, message: "half-set key/salt pair: encryption will fail" }];
        }
        // Both unset: derivable from a usable APP_SECRET
        if (secretOk(ctx, names[0])) return [];
        return [{
            rule: "payment-encryption-pair",
            severity: "warn",
            names: [...names, "APP_SECRET"],
            message: "neither set and no usable APP_SECRET to derive them; merchant credential encryption will fail",
        }];
    },
});

function vercelWarn(rule: string, name: string, message: string): EnvIssue {
    return { rule, severity: "warn", names: [name], message };
}

const vercelMode = defineEnvRule({
    id: "vercel-mode",
    check({ env, mode }) {
        if (mode !== "vercel") return [];
        const issues: EnvIssue[] = [];
        if (env.QUEUE_DRIVER?.trim() !== "inline") {
            issues.push(vercelWarn("vercel-queue-driver", "QUEUE_DRIVER", "should be inline on Vercel; background jobs need the inline driver"));
        }
        // Own variable only: Vercel Cron sends an explicit project env var, never a derived one
        if (!isSet(env, "CRON_SECRET")) {
            issues.push(vercelWarn("vercel-cron-secret", "CRON_SECRET", "missing; scheduled jobs will not run"));
        }
        if (env.NEXT_PUBLIC_REALTIME_DRIVER?.trim() !== "none") {
            issues.push(vercelWarn("vercel-realtime-driver", "NEXT_PUBLIC_REALTIME_DRIVER", "should be none on Vercel; there is no WebSocket server"));
        }
        if (env.STORAGE_ENVIROMENT?.trim() !== "supabase") {
            issues.push(vercelWarn("vercel-storage", "STORAGE_ENVIROMENT", "should be supabase on Vercel; local file storage is unavailable"));
        }
        return issues;
    },
});

export const coreRules: readonly EnvRule[] = [
    dbConnString,
    dbName,
    sessionSecret,
    placeholderSecrets,
    mailTransport,
    emailFrom,
    authUrl,
    paymentEncryptionPair,
    vercelMode,
];
