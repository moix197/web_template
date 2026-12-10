/**
 * Industry keys by feature, for config files (hook `condition: { path:
 * "industry", in: [...] }`). Pure and client-safe: config files import this
 * instead of the server-side `lib/industryFeatures.ts`.
 *
 * Active industries only (`listActiveIndustries`, the same source as the
 * server gate): legacy and unknown keys are in neither list, so a
 * condition built from either never matches them. `system` follows the
 * deployment rule (README decision 1): it has a feature exactly when some
 * workspace industry has it, so a system-industry tenant behaves as today.
 */
import { listActiveIndustries, SYSTEM_INDUSTRY_KEY } from "./activeIndustries";
import { resolveFeatures } from "./_core/defineIndustry";
import type { IndustryFeature } from "./_core/features";

function workspaceIndustries() {
    return listActiveIndustries().filter((entry) => entry.key !== SYSTEM_INDUSTRY_KEY);
}

function hasSystemIndustry(): boolean {
    return listActiveIndustries().some((entry) => entry.key === SYSTEM_INDUSTRY_KEY);
}

/** Registry industries with `feature`, split by whether they have it. */
function partitionByFeature(feature: IndustryFeature): { with: string[]; without: string[] } {
    const workspaces = workspaceIndustries();
    const withKeys: string[] = workspaces.filter((entry) => resolveFeatures(entry).has(feature)).map((entry) => entry.key);
    const withoutKeys: string[] = workspaces.filter((entry) => !resolveFeatures(entry).has(feature)).map((entry) => entry.key);
    if (hasSystemIndustry()) (withKeys.length > 0 ? withKeys : withoutKeys).push(SYSTEM_INDUSTRY_KEY);
    return { with: withKeys, without: withoutKeys };
}

/** Registry industries that have `feature`. */
export function industriesWithFeature(feature: IndustryFeature): string[] {
    return partitionByFeature(feature).with;
}

/** Registry industries that turn `feature` off. */
export function industriesWithoutFeature(feature: IndustryFeature): string[] {
    return partitionByFeature(feature).without;
}
