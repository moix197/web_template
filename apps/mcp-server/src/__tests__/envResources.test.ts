import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { ENV_DOCUMENTATION, ENV_DOC_INTENTIONAL_OMISSIONS } from "../resources/envResources.js";

// ---------------------------------------------------------------------------
// Env doc guard tests — protect envResources.ts against silent drift.
//
// envResources.ts is a HAND-MAINTAINED snapshot of apps/base-app/.env.example.
// These guards keep the two in sync in BOTH directions:
//   (1) every ACTIVE (non-commented) var in .env.example is documented in
//       ENV_DOCUMENTATION OR listed in ENV_DOC_INTENTIONAL_OMISSIONS — a new
//       undocumented active var MUST fail (drift signal);
//   (2) no documented var is stale — every documented var is either active in
//       .env.example or intentionally allowlisted.
//
// IMPORTANT: .env.example contains commented-out vars (e.g. `# MONGO_URI=...`).
// We strip `#`-prefixed lines before extracting names so they are NOT treated
// as active. (Port VALUES may be rewritten by git-wt in a worktree, but var
// NAMES are unchanged — names are all that matter here.)
// ---------------------------------------------------------------------------

// This file lives at apps/mcp-server/src/__tests__/, four levels under repo
// root; .env.example lives at apps/base-app/.env.example off that root.
const ENV_EXAMPLE_PATH = resolve(__dirname, "../../../../apps/base-app/.env.example");

/** Parse ACTIVE (non-comment) env var names from a .env.example file body. */
function parseActiveVarNames(body: string): string[] {
    const names: string[] = [];
    for (const rawLine of body.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (line === "" || line.startsWith("#")) continue; // skip blanks + comments
        const match = line.match(/^([A-Z0-9_]+)\s*=/);
        if (match) names.push(match[1]!);
    }
    return names;
}

/** Parse commented placeholder var names (`# VAR=`) from a .env.example body. */
function parseCommentedVarNames(body: string): string[] {
    return body
        .split(/\r?\n/)
        .map((l) => l.trim().match(/^#\s*([A-Z][A-Z0-9_]*)\s*=/)?.[1])
        .filter((n): n is string => Boolean(n));
}

// Read + parse .env.example ONCE; every suite below reuses this.
const ENV_EXAMPLE_BODY = readFileSync(ENV_EXAMPLE_PATH, "utf8");
const ACTIVE_VARS = parseActiveVarNames(ENV_EXAMPLE_BODY);
// Optional vars are deliberately commented out as `# VAR=` placeholders.
const PRESENT_VARS = new Set([...ACTIVE_VARS, ...parseCommentedVarNames(ENV_EXAMPLE_BODY)]);

describe("envResources — .env.example path", () => {
    it("resolves to an existing .env.example file", () => {
        expect(existsSync(ENV_EXAMPLE_PATH)).toBe(true);
    });
});

describe("envResources — env doc completeness vs .env.example", () => {
    const activeVars = ACTIVE_VARS;
    const documented = new Set(ENV_DOCUMENTATION.map((e) => e.name));

    it("parses a non-trivial set of active vars (sanity)", () => {
        // Guards against a parser regression silently making every assertion vacuous.
        expect(activeVars.length).toBeGreaterThan(20);
        // NEXT_PUBLIC_SYSTEM_TENANT_SLUG is the var this refresh added — anchor it.
        expect(activeVars).toContain("NEXT_PUBLIC_SYSTEM_TENANT_SLUG");
    });

    it("every active .env.example var is documented OR intentionally omitted", () => {
        const undocumented = activeVars.filter(
            (name) => !documented.has(name) && !ENV_DOC_INTENTIONAL_OMISSIONS.has(name)
        );
        // A NEW undocumented active var MUST fail here (drift signal).
        expect(undocumented).toEqual([]);
    });

    it("documents NEXT_PUBLIC_SYSTEM_TENANT_SLUG", () => {
        expect(documented.has("NEXT_PUBLIC_SYSTEM_TENANT_SLUG")).toBe(true);
    });
});

describe("envResources — no stale documented vars", () => {
    it("every documented var is active in .env.example or allowlisted", () => {
        const activeVars = PRESENT_VARS;
        const stale = ENV_DOCUMENTATION.map((e) => e.name).filter(
            (name) => !activeVars.has(name) && !ENV_DOC_INTENTIONAL_OMISSIONS.has(name)
        );
        // A documented var that is neither active nor allowlisted is stale drift.
        expect(stale).toEqual([]);
    });

    it("documents APP_SECRET and its derivation", () => {
        const entry = ENV_DOCUMENTATION.find((e) => e.name === "APP_SECRET");
        expect(entry?.description).toContain("derived");
        expect(entry?.publiclyExposed).toBe(false);
    });

    it("secrets derivable from APP_SECRET are not marked required", () => {
        const byName = new Map(ENV_DOCUMENTATION.map((e) => [e.name, e]));
        expect(byName.get("NEXTAUTH_SECRET")?.required).toBe(false);
        expect(byName.get("NEXTAUTH_SECRET")?.description).toContain("Required unless APP_SECRET is set");
        for (const name of ["PAYMENT_ENCRYPTION_KEY", "PAYMENT_ENCRYPTION_SALT"]) {
            expect(byName.get(name)?.required).toBe(false);
            expect(byName.get(name)?.description).toContain("optional as a pair: derived from APP_SECRET when both are unset");
        }
        expect(byName.get("APP_SECRET")?.description).toContain("PAYMENT_ENCRYPTION_KEY/_SALT");
        expect(byName.get("WS_SECRET")?.required).toBe(false);
        expect(byName.get("WS_SECRET")?.description).toContain("Required unless APP_SECRET is set");
        expect(byName.get("APP_SECRET")?.description).toContain("WS_SECRET");
    });
});

describe("envResources — intentional-omission allowlist sanity", () => {
    it("no allowlist entry is also documented (overlap would be contradictory)", () => {
        const documented = new Set(ENV_DOCUMENTATION.map((e) => e.name));
        const overlap = [...ENV_DOC_INTENTIONAL_OMISSIONS].filter((name) => documented.has(name));
        expect(overlap).toEqual([]);
    });
});

describe("envResources — entry shape invariant", () => {
    it("publiclyExposed is true exactly for NEXT_PUBLIC_-prefixed vars", () => {
        const offenders = ENV_DOCUMENTATION.filter(
            (e) => e.publiclyExposed !== e.name.startsWith("NEXT_PUBLIC_")
        );
        expect(offenders.map((e) => e.name)).toEqual([]);
    });
});
