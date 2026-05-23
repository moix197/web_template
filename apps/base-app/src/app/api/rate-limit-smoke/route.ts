// Scratch route — Phase 9 hil smoke harness for @moix197/rate-limit.
// DELETE before merging feat/rate-limit-package into develop.
//
// Switch strategies by uncommenting the relevant `rateLimit` block.
// Run:
//   curl http://localhost:3700/api/rate-limit-smoke
// (port comes from git-wt's allocated port for this worktree)
//
// Expected:
//   fixed-window  → first 2 calls 200, 3rd within 10s returns 429 + headers
//   observe: true → 3rd call returns 200 but stderr shows a JSON log line
//   RATE_LIMIT_ENABLED=false → 3rd call returns 200, no log line
//   sliding-window → boundary-crossing limit holds (no cliff)
//   token-bucket   → 5 burst, then 429, refill 1/sec
//
// Headers on 429: X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset,
//                  Retry-After, plus the framework's X-Request-Id.

import { customApiHandler as apiHandler } from "@/lib/customApiHandler";

async function smokeHandler(_req: Request) {
    return { ok: true, ts: Date.now() };
}

export const GET = apiHandler(
    { GET: smokeHandler },
    {
        rateLimit: {
            strategy: "fixed-window",
            limit: 2,
            windowMs: 10_000,
            observe: false,
            key: "smoke-test",
        },
        // --- swap with these to test other strategies ---
        // rateLimit: {
        //     strategy: "sliding-window",
        //     limit: 3,
        //     windowMs: 10_000,
        //     observe: false,
        //     key: "smoke-test",
        // },
        // rateLimit: {
        //     strategy: "token-bucket",
        //     burst: 5,
        //     rate: 1,
        //     limit: 5,        // must equal burst for buildResult math
        //     windowMs: 60_000,
        //     observe: false,
        //     key: "smoke-test",
        // },
    }
);
