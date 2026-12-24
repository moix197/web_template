/**
 * Static scan of one route source for its route-level `rateLimit` policies,
 * used by routeRateLimitPrefixes.test.ts. It fails closed: anything it cannot
 * read as a literal prefix in an inline handler config is reported as a
 * problem instead of being skipped.
 */

export interface RouteRateLimitScan {
    /** Literal prefix of each readable policy. */
    prefixes: string[];
    /** Why a policy (or the handler config that may hold one) could not be read. */
    problems: string[];
}

interface CallArgument {
    text: string;
    /** Offsets of the argument in the scanned source. */
    from: number;
    to: number;
}

/** Single- or double-quoted literal; template literals are not accepted as prefixes. */
const QUOTED = `(?:"([^"\\n]+)"|'([^'\\n]+)')`;
const PREFIX_FIELD = new RegExp(`\\bprefix\\s*:\\s*${QUOTED}\\s*[,}\\n]`);
const DURABLE_CALL = new RegExp(`^durableIpRateLimit\\(\\s*${QUOTED}\\s*[,)]`);
const HANDLER_CALL = /\b\w*[aA]piHandler\s*\(/g;
const RATE_LIMIT_TOKEN = /(?<![\w$.])rateLimit(?![\w$])/g;

/** Block and line comments removed (a `//` right after `:` or a quote, as in URLs, is kept). */
function stripComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'`\\])\/\/[^\n]*/gm, "$1");
}

/** Index just past the bracket that closes the one at `start`. */
function closingIndex(source: string, start: number): number {
    const open = source[start];
    const close = open === "(" ? ")" : open === "[" ? "]" : "}";
    let depth = 0;
    for (let i = start; i < source.length; i += 1) {
        if (source[i] === open) depth += 1;
        if (source[i] === close && --depth === 0) return i + 1;
    }
    return source.length;
}

/** Top-level comma-separated arguments of the call whose `(` is at `start`. */
function callArguments(source: string, start: number): CallArgument[] {
    const end = closingIndex(source, start) - 1;
    const args: CallArgument[] = [];
    let depth = 0;
    let from = start + 1;
    for (let i = start + 1; i <= end; i += 1) {
        if (i === end || (source[i] === "," && depth === 0)) {
            args.push({ text: source.slice(from, i).trim(), from, to: i });
            from = i + 1;
        } else if ("([{".includes(source[i]!)) depth += 1;
        else if (")]}".includes(source[i]!)) depth -= 1;
    }
    return args.filter((arg) => arg.text !== "");
}

/** Whether an object literal spreads anything at its own top level. */
function hasTopLevelSpread(objectLiteral: string): boolean {
    let depth = 0;
    for (let i = 0; i < objectLiteral.length; i += 1) {
        if ("([{".includes(objectLiteral[i]!)) depth += 1;
        if (")]}".includes(objectLiteral[i]!)) depth -= 1;
        if (depth === 1 && objectLiteral.startsWith("...", i)) return true;
    }
    return false;
}

/** Prefix of the policy right after a `rateLimit` token, or why it is unreadable. */
function readPolicy(afterToken: string): { prefix: string } | { problem: string } {
    const colon = afterToken.match(/^\s*:\s*/);
    if (!colon) return { problem: "rateLimit is not written as `rateLimit: <policy>` (shorthand or computed key)" };
    const value = afterToken.slice(colon[0].length);
    if (value.startsWith("{")) {
        const policy = value.slice(0, closingIndex(value, 0));
        if (hasTopLevelSpread(policy)) return { problem: "rateLimit policy spreads another object" };
        const match = policy.match(PREFIX_FIELD);
        return match ? { prefix: match[1] ?? match[2]! } : { problem: "rateLimit prefix is not a quoted string literal" };
    }
    const call = value.match(DURABLE_CALL);
    if (call) return { prefix: call[1] ?? call[2]! };
    return { problem: 'rateLimit value is neither an inline object nor durableIpRateLimit("literal", ...)' };
}

/** Policies inside one handler config argument. */
function scanHandlerConfig(config: string, scan: RouteRateLimitScan): void {
    if (!config.startsWith("{")) {
        scan.problems.push(`handler config \`${config.slice(0, 40)}\` is not an inline object literal`);
        return;
    }
    if (hasTopLevelSpread(config)) scan.problems.push("handler config spreads another object");
    for (const match of config.matchAll(RATE_LIMIT_TOKEN)) {
        const result = readPolicy(config.slice(match.index + match[0].length));
        if ("prefix" in result) scan.prefixes.push(result.prefix);
        else scan.problems.push(result.problem);
    }
}

/**
 * Reads every `rateLimit` policy of a route source. Each `*apiHandler(...)`
 * call's second argument (its options) must be an inline object literal
 * without spreads; each `rateLimit` in it must be
 * `rateLimit: { prefix: "literal", ... }` or
 * `rateLimit: durableIpRateLimit("literal", ...)`. A `rateLimit` anywhere else
 * in the file is a problem too (it could reach a handler indirectly).
 */
export function scanRouteRateLimits(source: string): RouteRateLimitScan {
    const code = stripComments(source);
    const scan: RouteRateLimitScan = { prefixes: [], problems: [] };
    const configs: CallArgument[] = [];
    for (const call of code.matchAll(HANDLER_CALL)) {
        const config = callArguments(code, call.index + call[0].length - 1)[1];
        if (!config) continue;
        configs.push(config);
        scanHandlerConfig(config.text, scan);
    }
    for (const token of code.matchAll(RATE_LIMIT_TOKEN)) {
        const inConfig = configs.some(({ from, to }) => token.index >= from && token.index < to);
        if (!inConfig) scan.problems.push("rateLimit appears outside a handler config");
    }
    return scan;
}
