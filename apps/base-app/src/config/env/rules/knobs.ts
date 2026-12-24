/**
 * Tuning knobs: optional variables with a typed shape and a code default.
 * A malformed value is a warning naming the variable (never the value); unset is silent.
 * `default` documents what the read site uses when unset; the reads are not rewritten.
 */
import { z } from "zod";
import { defineEnvRule, isSet, matchesSchema, type EnvIssue, type EnvMap, type EnvRule } from "../ruleKit";

export type KnobKind = "int" | "number" | "intList" | "bool" | "cron" | "enum";

export interface Knob {
    name: string;
    kind: KnobKind;
    /** Documentation only: the value the code uses when the variable is unset. */
    default: string;
    min?: number;
    max?: number;
    values?: readonly string[];
}

const int = (name: string, def: string, min = 0, max?: number): Knob => ({ name, kind: "int", default: def, min, max });
const bool = (name: string, def: string): Knob => ({ name, kind: "bool", default: def });
const oneOf = (name: string, def: string, values: readonly string[]): Knob => ({ name, kind: "enum", default: def, values });

export const knobs: readonly Knob[] = [
    // Queue
    int("QUEUE_CONCURRENCY_SUBSCRIPTION", "5", 1),
    int("QUEUE_CONCURRENCY_EMAIL", "10", 1),
    int("QUEUE_CONCURRENCY_SCHEDULED", "1", 1),
    int("QUEUE_MAX_RETRIES", "3"),
    int("QUEUE_BACKOFF_DELAY", "5000"),
    { name: "QUEUE_SUBSCRIPTION_CRON", kind: "cron", default: "every 15 minutes" },
    oneOf("ENABLE_NOTIFICATION_DIGEST", "true", ["true", "false"]),
    { name: "SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON", kind: "cron", default: "every 15 minutes from 9:00 to 11:45 UTC" },
    oneOf("ENABLE_UNFINISHED_PAYMENTS_CHECK", "true", ["true", "false"]),
    { name: "SCHEDULED_JOBS_UNFINISHED_PAYMENTS_CRON", kind: "cron", default: "every 15 minutes" },
    int("CRON_TICK_WINDOW_MINUTES", "5", 1),
    int("REDIS_PORT", "6379", 1, 65535),
    oneOf("QUEUE_DRIVER", "bullmq", ["bullmq", "inline"]),
    // Rate limit
    bool("RATE_LIMIT_ENABLED", "true"),
    int("RATE_LIMIT_TRUSTED_PROXY", "0"),
    bool("RATE_LIMIT_REQUIRE_CLIENT_IP", "false"),
    int("MAGIC_LINK_RATE_LIMIT_WINDOW_MS", "900000", 1),
    int("MAGIC_LINK_RATE_LIMIT_PER_EMAIL_IP", "3", 1),
    int("MAGIC_LINK_RATE_LIMIT_PER_EMAIL", "5", 1),
    // Auth / session
    int("AUTH_SESSION_MAX_AGE_SECONDS", "604800", 1),
    int("AUTH_ROLE_REFRESH_SECONDS", "300", 1),
    oneOf("AUTH_LEGACY_ACCOUNT_CHECK", "off", ["on", "off"]),
    // AI
    { name: "AI_CONFIDENCE_THRESHOLD", kind: "number", default: "0.6", min: 0, max: 1 },
    int("AI_LLM_MAX_INPUT_CHARS", "40000", 8000, 400000),
    int("AI_LLM_TENANT_DAILY_REQUESTS", "300", 1),
    int("AI_EMAIL_MAX_BODY_CHARS", "8000", 500, 50000),
    int("AI_EMAIL_CLASSIFY_MAX_BODY_CHARS", "2000", 500, 50000),
    int("AI_MAX_ITEMS_PER_CATEGORY", "5", 1),
    int("AI_MAX_CHARS_PER_ITEM", "500", 1),
    int("AI_MAX_DRAFT_RETRIES", "3"),
    int("AI_RATE_LIMIT_MAX", "10", 1),
    int("AI_RATE_LIMIT_DURATION", "60000", 1),
    // DB
    int("DB_MAX_POOL_SIZE", "driver default", 1),
    int("DB_SERVER_SELECTION_TIMEOUT_MS", "30000", 1),
    int("DB_MAX_QUERY_LIMIT", "5000", 1),
    bool("DB_STRICT_TENANT_WRITES", "false"),
    // Billing
    int("TRIAL_DURATION_DAYS", "30", 1),
    { name: "TRIAL_WARNING_INTERVALS", kind: "intList", default: "7,3,1" },
    oneOf("SUBSCRIPTION_UNPAID_SWEEP", "report", ["report", "enforce"]),
    { name: "SUBSCRIPTION_UNPAID_GRACE_DAYS", kind: "number", default: "3", min: 0 },
    { name: "PAYMENT_WEBHOOK_RETRY_WINDOW_HOURS", kind: "number", default: "6", min: 0 },
    // Misc
    int("API_JSON_MAX_BYTES", "1048576", 1),
    int("UPLOAD_MAX_BYTES", "26214400", 1),
    int("AUDIT_LOG_RETENTION_DAYS", "2555", 1, 36500),
    int("DISCARD_EMAIL_RETENTION_DAYS", "1"),
    int("DISCARD_CLEANUP_BATCH_SIZE", "100", 1),
    int("OBSERVABILITY_WRITE_TIMEOUT_MS", "3000", 1),
    bool("OBSERVABILITY_WRITES_ENABLED", "true"),
    int("CIRCUIT_BREAKER_FAILURE_THRESHOLD", "5", 1),
    int("CIRCUIT_BREAKER_COOLDOWN_MS", "30000", 1),
    int("REALTIME_SESSION_RECHECK_MS", "60000", 15000, 3600000),
    oneOf("LOG_LEVEL", "info", ["debug", "info", "warn", "error"]),
    bool("MIDDLEWARE_ENABLED", "true"),
    bool("DEBUG_WS", "false"),
    int("PORT", "3000", 1, 65535),
    int("WS_PORT", "4001", 1, 65535),
    oneOf("MCP_TRANSPORT", "stdio", ["stdio", "http"]),
];

const BOOL_VALUES = ["true", "false", "1", "0"] as const;
const INT = /^\d+$/;
const CRON_FIELD = /^[0-9*/,\-?A-Za-z]+$/;

function isInRange(n: number, knob: Knob): boolean {
    return n >= (knob.min ?? Number.NEGATIVE_INFINITY) && n <= (knob.max ?? Number.POSITIVE_INFINITY);
}

const trimmed = () => z.string().trim();
const lowered = () => trimmed().toLowerCase();

/** One Zod schema per knob kind; accepts exactly what the hand-written checks accepted. */
function knobSchema(knob: Knob): z.ZodType {
    switch (knob.kind) {
        case "int":
            return trimmed().regex(INT).refine((v) => isInRange(Number(v), knob));
        case "number":
            return trimmed().min(1).refine((v) => Number.isFinite(Number(v)) && isInRange(Number(v), knob));
        case "intList":
            return trimmed().transform((v) => v.split(",").map((part) => part.trim())).pipe(z.array(z.string().regex(INT)));
        case "bool":
            return lowered().pipe(z.enum(BOOL_VALUES));
        case "cron":
            return trimmed().transform((v) => v.split(/\s+/)).pipe(z.array(z.string().regex(CRON_FIELD)).min(5).max(6));
        case "enum":
            return lowered().pipe(z.enum(knob.values ?? []));
    }
}

function describeExpected(knob: Knob): string {
    switch (knob.kind) {
        case "int":
        case "number": {
            const range = knob.max !== undefined ? `${knob.min ?? 0}..${knob.max}` : `>= ${knob.min ?? 0}`;
            return `${knob.kind === "int" ? "an integer" : "a number"} ${range}`;
        }
        case "intList":
            return "a comma-separated list of integers";
        case "bool":
            return "true or false";
        case "cron":
            return "a cron expression";
        case "enum":
            return `one of ${(knob.values ?? []).join(", ")}`;
    }
}

export function checkKnobs(env: EnvMap, table: readonly Knob[] = knobs): EnvIssue[] {
    return table
        .filter((knob) => isSet(env, knob.name) && !matchesSchema(env, knob.name, knobSchema(knob)))
        .map((knob) => ({
            rule: "knob",
            severity: "warn" as const,
            names: [knob.name],
            message: `invalid value; expected ${describeExpected(knob)} (code default: ${knob.default})`,
        }));
}

const knobRule = defineEnvRule({
    id: "knobs",
    check: ({ env }) => checkKnobs(env),
});

export const knobRules: readonly EnvRule[] = [knobRule];
