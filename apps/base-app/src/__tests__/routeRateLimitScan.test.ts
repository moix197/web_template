import { describe, it, expect } from "vitest";
import { scanRouteRateLimits } from "./routeRateLimitScan";

const route = (options: string) => `
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
async function handler() { return { ok: true }; }
export const POST = apiHandler({ POST: handler }, ${options});
`;

describe("scanRouteRateLimits", () => {
    it.each<[string, string, string[]]>([
        ["inline object policy", `{ auth: { action: "update" }, rateLimit: { prefix: "invite", max: 5 } }`, ["invite"]],
        ["single-quoted prefix", `{ rateLimit: { windowMs: 60_000, prefix: 'pdf-extract' } }`, ["pdf-extract"]],
        ["durable helper", `{ rateLimit: durableIpRateLimit("auth-otp", 5, { windowMs: 1 }) }`, ["auth-otp"]],
        ["whitespace before the colon", `{ rateLimit : { prefix: "upload" } }`, ["upload"]],
        ["no rateLimit", `{ auth: { action: "read" } }`, []],
        ["commented-out policy", `{ auth: {} /* rateLimit: x */, // rateLimit,\n }`, []],
    ])("reads %s", (_label, options, prefixes) => {
        expect(scanRouteRateLimits(route(options))).toEqual({ prefixes, problems: [] });
    });

    it("reads a route without a handler options argument", () => {
        const source = `export const POST = apiHandler({ POST: handler });`;
        expect(scanRouteRateLimits(source)).toEqual({ prefixes: [], problems: [] });
    });

    it("ignores identifiers that only contain rateLimit", () => {
        const source = `import { rateLimitWebhook } from "x";\nawait rateLimitWebhook(req);\nctx.rateLimit;`;
        expect(scanRouteRateLimits(source)).toEqual({ prefixes: [], problems: [] });
    });

    it.each<[string, string, RegExp]>([
        ["shorthand followed by a comma", `{ auth: {}, rateLimit, observability: {} }`, /shorthand/],
        ["shorthand closing the object", `{ auth: {}, rateLimit }`, /shorthand/],
        ["quoted key", `{ "rateLimit": { prefix: "x" } }`, /shorthand or computed/],
        ["policy from a variable", `{ rateLimit: inviteLimit }`, /neither an inline object/],
        ["prefix from a variable", `{ rateLimit: { prefix: PREFIX, max: 5 } }`, /not a quoted string literal/],
        ["prefix shorthand", `{ rateLimit: { prefix, max: 5 } }`, /not a quoted string literal/],
        ["template-literal prefix", "{ rateLimit: { prefix: `upload-${kind}` } }", /not a quoted string literal/],
        ["plain template-literal prefix", "{ rateLimit: { prefix: `upload` } }", /not a quoted string literal/],
        ["template-literal durable prefix", "{ rateLimit: durableIpRateLimit(`otp-${x}`, 5) }", /neither an inline object/],
        ["spread inside the policy", `{ rateLimit: { ...base, prefix: "x" } }`, /policy spreads/],
        ["spread handler config", `{ ...sharedOptions, auth: {} }`, /handler config spreads/],
        ["imported handler config", `routeConfig`, /`routeConfig` is not an inline object literal/],
        ["handler config from a call", `buildOptions("x")`, /is not an inline object literal/],
    ])("fails closed on %s", (_label, options, problem) => {
        const scan = scanRouteRateLimits(route(options));
        expect(scan.problems).toEqual([expect.stringMatching(problem)]);
    });

    it("fails closed on a rateLimit outside the handler config", () => {
        const source = `const routeConfig = { rateLimit: { prefix: "x" } };\nexport const POST = apiHandler({ POST: h }, { auth: {} });`;
        expect(scanRouteRateLimits(source).problems).toEqual([
            expect.stringMatching(/outside a handler config/),
        ]);
    });
});
