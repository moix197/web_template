/**
 * Response headers a product may add on every page. None of them can loosen what
 * core sends: core's own headers are not here, and a second
 * `Content-Security-Policy` can only forbid more (browsers apply every policy).
 */
const ALLOWED = new Set([
    "content-security-policy",
    "cross-origin-embedder-policy",
    "cross-origin-opener-policy",
    "cross-origin-resource-policy",
    "nel",
    "origin-agent-cluster",
    "report-to",
    "reporting-endpoints",
    "x-dns-prefetch-control",
    "x-permitted-cross-domain-policies",
    "x-robots-tag",
]);

const CSP = "content-security-policy";

/** @typedef {{ key: string, value: string }} Header */

/** @param {readonly Header[]} added */
function assertAllowed(added) {
    const seen = new Set();
    for (const { key, value } of added) {
        const name = key.toLowerCase();
        if (!ALLOWED.has(name)) throw new Error(`packages/product/headers.mjs: "${key}" cannot be set by the product. Allowed: ${[...ALLOWED].join(", ")}`);
        if (seen.has(name)) throw new Error(`packages/product/headers.mjs: "${key}" is listed twice`);
        if (!value.trim() || /[\r\n]/.test(value)) throw new Error(`packages/product/headers.mjs: "${key}" needs a value on one line`);
        seen.add(name);
    }
}

/**
 * Core's headers unchanged, plus the product's. A product policy is appended to
 * core's in the same header, separated by a comma: both apply.
 *
 * @param {readonly Header[]} core
 * @param {readonly Header[]} added
 * @returns {Header[]}
 */
export function mergeHeaders(core, added) {
    assertAllowed(added);
    const isPolicy = (/** @type {Header} */ header) => header.key.toLowerCase() === CSP;
    const policy = added.find(isPolicy);
    if (policy && !core.some(isPolicy)) throw new Error("core sends no Content-Security-Policy to add to");
    return [
        ...core.map((header) => (policy && isPolicy(header) ? { ...header, value: `${header.value}, ${policy.value}` } : header)),
        ...added.filter((header) => !isPolicy(header)),
    ];
}
