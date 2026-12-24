const IMAGE_URL_NAMES = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_IMAGE_BASE_URL"];

/**
 * Hosts `next/image` may load from: this deployment's own storage. Read at
 * build time. None configured (or not an http(s) URL) = no remote host allowed.
 *
 * @param {Readonly<Record<string, string | undefined>>} env
 */
export function getImageRemotePatterns(env) {
    const origins = IMAGE_URL_NAMES.map((name) => env[name]?.trim() ?? "")
        .filter((value) => URL.canParse(value))
        .map((value) => new URL(value).origin)
        .filter((origin) => /^https?:/.test(origin));
    return [...new Set(origins)].map((origin) => {
        const { protocol, hostname, port } = new URL(origin);
        return {
            protocol: protocol === "https:" ? /** @type {const} */ ("https") : /** @type {const} */ ("http"),
            hostname,
            port,
        };
    });
}
