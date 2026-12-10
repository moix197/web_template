/**
 * The deployment's active industries: the single source for both the
 * server-side feature gate (`lib/industryFeatures.ts`) and the client-safe
 * config keys (`featureKeys.ts`), so the two never disagree. Registry entries
 * only (legacy keys are never entries). `poc-workspaces` narrows this to the
 * deployment subset. Pure and client-safe.
 */
import { industryRegistry } from "./registry";

export const SYSTEM_INDUSTRY_KEY = "system";

/** Non-legacy industries of the deployment, `system` included. */
export function listActiveIndustries() {
    return industryRegistry.list;
}
