/**
 * `ENABLED_INDUSTRIES`: the optional deployment subset of registry industries
 * (comma-separated; unset or empty means all). It narrows views only: the
 * Tenant enum and roles keep the full key list, so a disabled industry's
 * tenant still validates on save.
 *
 * Pure and client-safe. On the client the variable is undefined (all
 * enabled), so the server always re-validates.
 */
import { industryRegistry } from "./registry";

export const SYSTEM_INDUSTRY_KEY = "system";

/** Trims, drops empty items and always adds `system`; throws on a key outside `knownKeys`. */
export function parseEnabledIndustries(value: string | undefined, knownKeys: readonly string[]): ReadonlySet<string> {
    const requested = (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
    if (requested.length === 0) return new Set([...knownKeys, SYSTEM_INDUSTRY_KEY]);
    const unknown = requested.find((key) => !knownKeys.includes(key));
    if (unknown !== undefined) {
        throw new Error(`ENABLED_INDUSTRIES: unknown industry "${unknown}" (known: ${knownKeys.join(", ")})`);
    }
    return new Set([...requested, SYSTEM_INDUSTRY_KEY]);
}

/** The deployment subset. Reads the env on every call (no memo), so it throws on an unknown key. */
export function getEnabledIndustries(): ReadonlySet<string> {
    return parseEnabledIndustries(process.env.ENABLED_INDUSTRIES, industryRegistry.keys);
}

/** Whether `key` is in the deployment subset. */
export function isIndustryEnabled(key: string): boolean {
    return getEnabledIndustries().has(key);
}
