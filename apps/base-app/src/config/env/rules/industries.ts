/**
 * `ENABLED_INDUSTRIES` rule. An unknown key already breaks startup today:
 * `instrumentation.ts` -> `setupWorkers.ts` imports `@/data/config/configs`,
 * which loads `tenants.ts`, which calls `industriesWithFeature(...)` at module
 * evaluation and reaches `getEnabledIndustries()`, which throws. So it is an
 * error in production under the rollout rule. Never echoes the value.
 */
import { parseEnabledIndustries } from "../../../industries/enabledIndustries";
import { industryRegistry } from "../../../industries/registry";
import { defineEnvRule, errorIfBreaksToday, type EnvRule } from "../ruleKit";

const enabledIndustriesRule = defineEnvRule({
    id: "enabled-industries",
    check(ctx) {
        try {
            parseEnabledIndustries(ctx.env.ENABLED_INDUSTRIES, industryRegistry.keys);
            return [];
        } catch {
            return [
                {
                    rule: "enabled-industries",
                    severity: errorIfBreaksToday(ctx),
                    names: ["ENABLED_INDUSTRIES"],
                    message: `unknown industry key; known: ${industryRegistry.keys.join(", ")}`,
                },
            ];
        }
    },
});

export const industryRules: readonly EnvRule[] = [enabledIndustriesRule];
