/**
 * The deployment's active industries: the single source for both the
 * server-side feature gate (`lib/industryFeatures.ts`) and the client-safe
 * config keys (`featureKeys.ts`), so the two never disagree. Registry entries
 * only (legacy keys are never entries), narrowed to the `ENABLED_INDUSTRIES`
 * subset (`enabledIndustries.ts`). Pure and client-safe.
 */
import { industryRegistry } from "./registry";
import { getEnabledIndustries, SYSTEM_INDUSTRY_KEY } from "./enabledIndustries";

export { SYSTEM_INDUSTRY_KEY };

/** Non-legacy, enabled industries of the deployment, `system` included. */
export function listActiveIndustries() {
    const enabled = getEnabledIndustries();
    return industryRegistry.list.filter((entry) => enabled.has(entry.key));
}
