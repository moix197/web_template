/**
 * Capability rules: a feature is "used" when any of its variables is set, and
 * then needs its full set. Always warnings, never errors.
 */
import { anySet, defineEnvRule, isSet, secretOk, type EnvContext, type EnvIssue, type EnvRule } from "../ruleKit";

const warn = (rule: string, names: readonly string[], message: string): EnvIssue => ({
    rule,
    severity: "warn",
    names,
    message,
});

const googleSignIn = defineEnvRule({
    id: "google-sign-in",
    check({ env }) {
        const names = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"];
        if (!anySet(env, names)) return [];
        const missing = names.filter((name) => !isSet(env, name));
        return missing.length ? [warn("google-sign-in", missing, "Google sign-in is half configured; it needs both variables")] : [];
    },
});

export function missingGmail(ctx: EnvContext): string[] {
    const { env } = ctx;
    const missing: string[] = [];
    if (!isSet(env, "GMAIL_CLIENT_ID") && !isSet(env, "GOOGLE_CLIENT_ID")) missing.push("GMAIL_CLIENT_ID");
    if (!isSet(env, "GMAIL_CLIENT_SECRET") && !isSet(env, "GOOGLE_CLIENT_SECRET")) missing.push("GMAIL_CLIENT_SECRET");
    for (const name of ["GMAIL_REDIRECT_URI", "GMAIL_PUBSUB_TOPIC", "GMAIL_PUBSUB_AUDIENCE", "GMAIL_PUBSUB_SERVICE_ACCOUNT"]) {
        if (!isSet(env, name)) missing.push(name);
    }
    for (const name of ["EMAIL_INTEGRATION_STATE_SECRET", "EMAIL_ENCRYPTION_KEY", "EMAIL_ENCRYPTION_SALT"]) {
        if (!secretOk(ctx, name)) missing.push(name);
    }
    return missing;
}

/** True when any Gmail or email-encryption variable is set. */
export function gmailInUse(env: EnvContext["env"]): boolean {
    return Object.keys(env).some(
        (name) => isSet(env, name) && (name.startsWith("GMAIL_") || name.startsWith("EMAIL_ENCRYPTION_") || name === "EMAIL_INTEGRATION_STATE_SECRET")
    );
}

const gmail = defineEnvRule({
    id: "gmail",
    check(ctx) {
        if (!gmailInUse(ctx.env)) return [];
        const missing = missingGmail(ctx);
        return missing.length ? [warn("gmail", missing, "Gmail integration is in use but these variables are missing")] : [];
    },
});

const aiEmail = defineEnvRule({
    id: "ai-email",
    check({ env }) {
        const names = ["AI_LLM_API_KEY", "AI_LLM_BASE_URL"];
        if (!anySet(env, names)) return [];
        const missing = names.filter((name) => !isSet(env, name));
        return missing.length ? [warn("ai-email", missing, "AI email is half configured; it needs both variables")] : [];
    },
});

const PUBLIC_URL_NAMES = ["NEXT_PUBLIC_APP_URL", "WEBHOOK_BASE_URL", "PAYMENTS_PUBLIC_BASE_URL"] as const;

const paymentWebhookUrl = defineEnvRule({
    id: "payment-webhook-url",
    check({ env, production }) {
        if (!production || anySet(env, PUBLIC_URL_NAMES)) return [];
        return [warn("payment-webhook-url", PUBLIC_URL_NAMES, "none set; payment webhook URLs fall back to http://localhost:3000")];
    },
});

const ORIGIN_NAMES = ["NEXT_PUBLIC_APP_URL", "NEXTAUTH_URL", "AUTH_URL", "WEBHOOK_BASE_URL", "PAYMENTS_PUBLIC_BASE_URL"] as const;

function originOf(value: string): string | null {
    try {
        return new URL(value).origin;
    } catch {
        return null;
    }
}

const urlOrigins = defineEnvRule({
    id: "url-origins",
    check({ env }) {
        const issues: EnvIssue[] = [];
        const origins = new Map<string, string[]>();
        for (const name of ORIGIN_NAMES.filter((n) => isSet(env, n))) {
            const origin = originOf(env[name]?.trim() ?? "");
            if (origin === null) {
                issues.push(warn("url-origins", [name], "not a valid URL"));
                continue;
            }
            origins.set(origin, [...(origins.get(origin) ?? []), name]);
        }
        if (origins.size > 1) {
            issues.push(warn("url-origins", [...origins.values()].flat(), "app URL variables point to different origins"));
        }
        return issues;
    },
});

export const capabilityRules: readonly EnvRule[] = [googleSignIn, gmail, aiEmail, paymentWebhookUrl, urlOrigins];
