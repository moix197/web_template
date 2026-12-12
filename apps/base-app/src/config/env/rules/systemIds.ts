/**
 * System tenant/plan id rules. A malformed value is the only error here: it
 * already throws at startup today. Unset follows `flags.systemIdsRequired`.
 */
import { z } from "zod";
import { defineEnvRule, isSet, matchesSchema, prodError, type EnvIssue, type EnvRule } from "../ruleKit";

const OBJECT_ID = z.string().trim().regex(/^[0-9a-fA-F]{24}$/);
const SYSTEM_ID_NAMES = ["SYSTEM_TENANT_ID", "SYSTEM_DEFAULT_PLAN_ID"] as const;

const systemIds = defineEnvRule({
    id: "system-ids",
    check(ctx) {
        const { env, flags } = ctx;
        const issues: EnvIssue[] = [];
        for (const name of SYSTEM_ID_NAMES) {
            if (!isSet(env, name)) {
                if (flags.systemIdsRequired) {
                    issues.push({ rule: "system-ids", severity: "warn", names: [name], message: "unset; set it explicitly" });
                }
            } else if (!matchesSchema(env, name, OBJECT_ID)) {
                issues.push({ rule: "system-ids", severity: prodError(ctx), names: [name], message: "not a 24-character hex ObjectId" });
            }
        }
        return issues;
    },
});

export const systemIdRules: readonly EnvRule[] = [systemIds];
