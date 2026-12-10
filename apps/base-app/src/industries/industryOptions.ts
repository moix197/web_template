/**
 * Industry select options for workspace creation. Pure and client-safe
 * (imports only the registry and `enabledIndustries.ts`).
 *
 * - `publicIndustryOptions()`: the public "New workspace" select. The select
 *   enforcement on `/api/create` rejects anything else for everyone.
 * - `operatorIndustryOptions()`: the system owner's select
 *   (`/api/admin/workspaces`), `internal` industries included.
 *
 * Both list enabled (`ENABLED_INDUSTRIES`), non-legacy, non-system registry
 * entries in registration order.
 */
import type { LocalizedText } from "@moix197/helpers";
import type { IndustryRegistry, IndustryVisibility } from "./_core/defineIndustry";
import { industryRegistry, LEGACY_INDUSTRY_KEYS } from "./registry";
import { parseEnabledIndustries, SYSTEM_INDUSTRY_KEY } from "./enabledIndustries";

export interface IndustryOption {
    readonly value: string;
    readonly name: LocalizedText;
}

export interface OperatorIndustryOption extends IndustryOption {
    readonly visibility: IndustryVisibility;
}

type OptionsRegistry = Pick<IndustryRegistry, "list" | "keys">;

const LEGACY_KEYS: readonly string[] = LEGACY_INDUSTRY_KEYS;

/** Entries a workspace may be created in, ignoring visibility. */
function workspaceIndustryEntries(registry: OptionsRegistry) {
    const enabled = parseEnabledIndustries(process.env.ENABLED_INDUSTRIES, registry.keys);
    return registry.list.filter(
        (entry) => enabled.has(entry.key) && entry.key !== SYSTEM_INDUSTRY_KEY && !LEGACY_KEYS.includes(entry.key),
    );
}

/** The public creation select: `visibility: "public"` entries only. */
export function publicIndustryOptions(registry: OptionsRegistry = industryRegistry): IndustryOption[] {
    return workspaceIndustryEntries(registry)
        .filter((entry) => entry.visibility === "public")
        .map((entry) => ({ value: entry.key, name: entry.label }));
}

/** The operator creation select: public and internal entries, each with its visibility. */
export function operatorIndustryOptions(registry: OptionsRegistry = industryRegistry): OperatorIndustryOption[] {
    return workspaceIndustryEntries(registry).map((entry) => ({
        value: entry.key,
        name: entry.label,
        visibility: entry.visibility,
    }));
}
