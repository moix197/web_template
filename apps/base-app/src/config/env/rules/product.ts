/** Turns the product's plain list of variables into rules. They only add issues. */
import type { ProductEnvRule } from "@moix197/helpers";
import { defineEnvRule, isSet, prodError, type EnvRule } from "../ruleKit";

export function buildProductEnvRules(rules: readonly ProductEnvRule[]): EnvRule[] {
    return rules.map(({ name, required, pattern, message }) => {
        const id = `product-${name}`;
        return defineEnvRule({
            id,
            check(ctx) {
                const value = ctx.env[name]?.trim() ?? "";
                // `search` ignores the `lastIndex` a /g pattern would carry between calls
                const wrong = isSet(ctx.env, name) ? pattern !== undefined && value.search(pattern) === -1 : required === true;
                return wrong ? [{ rule: id, severity: prodError(ctx), names: [name], message }] : [];
            },
        });
    });
}
