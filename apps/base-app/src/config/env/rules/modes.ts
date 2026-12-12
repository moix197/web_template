/**
 * Mode and storage rules: self-hosted queue/Redis/realtime and storage settings.
 * Always warnings: none of these is an error under the env-check rollout rule.
 */
import { z } from "zod";
import { defineEnvRule, isSet, matchesSchema, secretOk, type EnvIssue, type EnvRule } from "../ruleKit";

const MIN_WS_SECRET = 32;
const WS_SECRET_SHAPE = z.string().min(MIN_WS_SECRET);

const warn = (rule: string, names: readonly string[], message: string): EnvIssue => ({
    rule,
    severity: "warn",
    names,
    message,
});

const selfHostedQueue = defineEnvRule({
    id: "self-hosted-queue",
    check({ env, mode }) {
        if (mode !== "self-hosted" || env.QUEUE_DRIVER?.trim() === "inline") return [];
        const issues: EnvIssue[] = [];
        if (!isSet(env, "REDIS_URL") && !isSet(env, "REDIS_HOST")) {
            issues.push(warn("queue-redis", ["REDIS_URL", "REDIS_HOST"], "neither set; the default Redis host is used"));
        }
        if (env.ENABLE_QUEUE_WORKERS?.trim() !== "true") {
            issues.push(warn("queue-workers", ["ENABLE_QUEUE_WORKERS"], "not true; no background jobs run"));
        }
        return issues;
    },
});

const selfHostedRealtime = defineEnvRule({
    id: "self-hosted-realtime",
    check(ctx) {
        const { env, mode } = ctx;
        if (mode !== "self-hosted" || env.NEXT_PUBLIC_REALTIME_DRIVER?.trim() === "none") return [];
        const issues: EnvIssue[] = [];
        if (isSet(env, "WS_SECRET")) {
            if (!matchesSchema(env, "WS_SECRET", WS_SECRET_SHAPE)) {
                issues.push(warn("realtime-ws-secret", ["WS_SECRET"], `shorter than ${MIN_WS_SECRET} characters; the realtime server rejects it`));
            }
        } else if (!secretOk(ctx, "WS_SECRET")) {
            issues.push(warn("realtime-ws-secret", ["WS_SECRET", "APP_SECRET"], "missing and no usable APP_SECRET to derive it; realtime auth will fail"));
        }
        for (const name of ["REALTIME_URL", "NEXT_PUBLIC_REALTIME_WS_URL"]) {
            if (!isSet(env, name)) issues.push(warn("realtime-url", [name], "missing; realtime is on but clients cannot reach the server"));
        }
        return issues;
    },
});

const storage = defineEnvRule({
    id: "storage",
    check({ env }) {
        if (env.STORAGE_ENVIROMENT?.trim() === "supabase") {
            const issues = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]
                .filter((name) => !isSet(env, name))
                .map((name) => warn("storage-supabase", [name], "missing; STORAGE_ENVIROMENT is supabase and file storage setup needs it"));
            // Supabase mode still builds object keys as `${UPLOADS_ROOT_PATH}/...` (filex_explorer helpers).
            if (!isSet(env, "UPLOADS_ROOT_PATH")) {
                issues.push(warn("storage-supabase", ["UPLOADS_ROOT_PATH"], "missing; supabase object keys are prefixed with it and would start with \"undefined/\""));
            }
            return issues;
        }
        if (isSet(env, "UPLOADS_ROOT_PATH")) return [];
        return [warn("storage-local", ["UPLOADS_ROOT_PATH"], "missing; local file storage has no fallback path")];
    },
});

export const modeRules: readonly EnvRule[] = [selfHostedQueue, selfHostedRealtime, storage];
