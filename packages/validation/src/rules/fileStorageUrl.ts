import type { RuleEnv } from "./ruleContext";

function parseHttpUrl(value: unknown): URL | null {
    if (typeof value !== "string" || value.length === 0) return null;
    try {
        const parsed = new URL(value);
        return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : null;
    } catch {
        return null;
    }
}

/** URL prefixes a stored file may use: the Supabase storage path and/or the local image base URL. */
export function fileStorageUrlPrefixes(env: RuleEnv): string[] {
    const prefixes: string[] = [];
    const supabaseUrl = parseHttpUrl(env.supabaseUrl);
    if (supabaseUrl) prefixes.push(`${supabaseUrl.origin}/storage/v1/`);
    const localBaseUrl = parseHttpUrl(env.imageBaseUrl);
    if (localBaseUrl) prefixes.push(localBaseUrl.href.replace(/\/+$/, "") + "/");
    return prefixes;
}
