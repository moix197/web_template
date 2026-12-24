import { describe, it, expect, vi, afterEach } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import {
    deriveAppSecret,
    describeSecretSources,
    getInternalSecret,
    getPaymentEncryptionKeys,
    getSessionSecret,
    getUnsubscribeLinkKey,
    isUsableAppSecret,
    reportAppSecretStatus,
    warnIfDerivedEncryptionKeyInUse,
} from "../server/appSecrets";

// KAT: computed once with crypto.hkdfSync("sha256", V, "app-secret-v1", label, 32).
// The realtime-server twin asserts these same literals.
const V = "0123456789abcdef0123456789abcdef";
const KAT = {
    "auth-session": "1dc7ea87376b6b43218861ed0195714a0a8e08434bf2356595c0630b94b8d696",
    ws: "c6ccad410b921b46fabc6657eac58ea1a4e18818318268f52154171729d0dae7",
    cron: "2fea85418cfef59c1500d4a1b9a6a35bcb1138e0f18f19a5eabd2dd1b2527795",
    health: "171cc949ce671b062f41401e7eb00e80815ecc05f714f9ae4f557fe88359a47c",
    "payment-encryption-key": "49bb6f366f9a537fac3e3e23602d788a784d9127c15c3f5bdae20b833a737fc4",
    "payment-encryption-salt": "f03e630cc3d2f4378da06cf27db65c8f196bdea1ae05134cdd5e3e69ee602ee7",
    "email-integration-state": "2d6b46e136cf25b1acaab8eb1a35eb25308cbcfa74760eeb36cde14241b49593",
} as const;

const REJECTED =
    "[secrets] APP_SECRET is set but rejected (needs >=32 chars and >=8 distinct characters); derived secrets are disabled";

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("deriveAppSecret (KAT)", () => {
    it.each(Object.entries(KAT))("label %s → known answer", (label, expected) => {
        expect(deriveAppSecret(V, label)).toBe(expected);
    });

    it("trims the input secret before deriving", () => {
        expect(deriveAppSecret(`  ${V}\n`, "ws")).toBe(KAT.ws);
    });
});

describe("getters with only APP_SECRET set", () => {
    const env = { APP_SECRET: V };

    it("derive every secret to the KAT", () => {
        expect(getSessionSecret(env)).toBe(KAT["auth-session"]);
        expect(getInternalSecret("WS_SECRET", env)).toBe(KAT.ws);
        expect(getInternalSecret("CRON_SECRET", env)).toBe(KAT.cron);
        expect(getInternalSecret("HEALTH_SECRET", env)).toBe(KAT.health);
        expect(getInternalSecret("EMAIL_INTEGRATION_STATE_SECRET", env)).toBe(KAT["email-integration-state"]);
        expect(getPaymentEncryptionKeys(env)).toEqual({
            key: KAT["payment-encryption-key"],
            salt: KAT["payment-encryption-salt"],
        });
    });

    it("reads process.env by default, at call time", () => {
        vi.stubEnv("AUTH_SECRET", "");
        vi.stubEnv("NEXTAUTH_SECRET", "");
        vi.stubEnv("APP_SECRET", V);
        expect(getSessionSecret()).toBe(KAT["auth-session"]);
        vi.stubEnv("AUTH_SECRET", "later");
        expect(getSessionSecret()).toBe("later");
    });
});

describe("isUsableAppSecret", () => {
    it.each([
        [V, true],
        [`  ${V}  `, true],
        ["a".repeat(64), false],
        ["changemechangemechangemechangeme", false], // 7 distinct chars
        ["0123456789abcdef0123456789abcde", false], // 31 chars
        ["", false],
        [undefined, false],
    ])("%j → %s", (raw, expected) => {
        expect(isUsableAppSecret(raw)).toBe(expected);
    });
});

describe("session secret precedence (Invariant)", () => {
    it.each([
        [{ NEXTAUTH_SECRET: "n", APP_SECRET: V }, "n"],
        [{ AUTH_SECRET: "a", APP_SECRET: V }, "a"],
        [{ AUTH_SECRET: "a", NEXTAUTH_SECRET: "n" }, "a"],
        [{ AUTH_SECRET: "", NEXTAUTH_SECRET: "", APP_SECRET: V }, KAT["auth-session"]],
        [{ AUTH_SECRET: "  ", NEXTAUTH_SECRET: "n" }, "n"],
        [{}, undefined],
    ])("%j → %s", (env, expected) => {
        expect(getSessionSecret(env)).toBe(expected);
    });

    it("returns an explicit value verbatim (no trim)", () => {
        expect(getSessionSecret({ AUTH_SECRET: "  padded  ", APP_SECRET: V })).toBe("  padded  ");
        expect(getInternalSecret("HEALTH_SECRET", { HEALTH_SECRET: " h ", APP_SECRET: V })).toBe(" h ");
    });
});

describe("unusable APP_SECRET", () => {
    it.each(["a".repeat(64), "changemechangemechangemechangeme"])(
        "%s → undefined everywhere, exactly one error log without the value",
        async (bad) => {
            vi.resetModules();
            const fresh = await import("../server/appSecrets");
            const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
            const env = { APP_SECRET: bad };

            expect(fresh.getSessionSecret(env)).toBeUndefined();
            expect(fresh.getSessionSecret(env)).toBeUndefined();
            expect(fresh.getInternalSecret("WS_SECRET", env)).toBeUndefined();
            expect(fresh.getPaymentEncryptionKeys(env)).toBeUndefined();

            expect(error).toHaveBeenCalledTimes(1);
            expect(error).toHaveBeenCalledWith(REJECTED);
            expect(JSON.stringify(error.mock.calls)).not.toContain(bad);
        },
    );

    it("does not log when APP_SECRET is unset or whitespace-only", async () => {
        vi.resetModules();
        const fresh = await import("../server/appSecrets");
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        expect(fresh.getSessionSecret({})).toBeUndefined();
        expect(fresh.getSessionSecret({ APP_SECRET: "   " })).toBeUndefined();
        expect(error).not.toHaveBeenCalled();
    });
});

describe("getInternalSecret", () => {
    it("explicit wins over derived", () => {
        expect(getInternalSecret("EMAIL_INTEGRATION_STATE_SECRET", { EMAIL_INTEGRATION_STATE_SECRET: "s", APP_SECRET: V })).toBe("s");
        expect(getInternalSecret("WS_SECRET", { WS_SECRET: "w", APP_SECRET: V })).toBe("w");
    });

    it("empty explicit counts as unset", () => {
        expect(getInternalSecret("HEALTH_SECRET", { HEALTH_SECRET: "", APP_SECRET: V })).toBe(KAT.health);
    });

    it("nothing set → undefined", () => {
        expect(getInternalSecret("CRON_SECRET", {})).toBeUndefined();
    });

    it("never derives CRON_SECRET on Vercel", () => {
        expect(getInternalSecret("CRON_SECRET", { VERCEL: "1", APP_SECRET: V })).toBeUndefined();
        expect(getInternalSecret("CRON_SECRET", { VERCEL: "1", CRON_SECRET: "c", APP_SECRET: V })).toBe("c");
        expect(getInternalSecret("HEALTH_SECRET", { VERCEL: "1", APP_SECRET: V })).toBe(KAT.health);
    });
});

describe("getUnsubscribeLinkKey", () => {
    it("is derived from APP_SECRET, whatever the session secret is", () => {
        const key = getUnsubscribeLinkKey({ APP_SECRET: V });
        expect(key).toBe(deriveAppSecret(V, "unsubscribe-link"));
        expect(key).toMatch(/^[0-9a-f]{64}$/);
        expect(Object.values(KAT)).not.toContain(key);
        expect(getUnsubscribeLinkKey({ APP_SECRET: V, AUTH_SECRET: "a" })).toBe(key);
    });

    it("without a usable APP_SECRET, from the session secret and never equal to it", () => {
        expect(getUnsubscribeLinkKey({ NEXTAUTH_SECRET: "n" })).toBe(deriveAppSecret("n", "unsubscribe-link"));
        expect(getUnsubscribeLinkKey({})).toBeUndefined();
    });
});

describe("getPaymentEncryptionKeys pair rule", () => {
    it.each([
        [{ PAYMENT_ENCRYPTION_KEY: "legacy-master-key", PAYMENT_ENCRYPTION_SALT: "legacy-salt", APP_SECRET: V }, { key: "legacy-master-key", salt: "legacy-salt" }],
        [{ PAYMENT_ENCRYPTION_KEY: "k", APP_SECRET: V }, undefined],
        [{ PAYMENT_ENCRYPTION_SALT: "s", APP_SECRET: V }, undefined],
        [{ PAYMENT_ENCRYPTION_KEY: "k" }, undefined],
        [{ PAYMENT_ENCRYPTION_SALT: "s" }, undefined],
        [{ PAYMENT_ENCRYPTION_KEY: "k", PAYMENT_ENCRYPTION_SALT: "", APP_SECRET: V }, undefined],
        [{}, undefined],
    ])("%j → %j", (env, expected) => {
        expect(getPaymentEncryptionKeys(env)).toEqual(expected);
    });
});

describe("describeSecretSources", () => {
    it("reports explicit (no value), derived (with value) and missing", () => {
        const sources = describeSecretSources({ NEXTAUTH_SECRET: "n", CRON_SECRET: "c", VERCEL: "", APP_SECRET: V, PAYMENT_ENCRYPTION_KEY: "k" });
        expect(sources).toEqual([
            { name: "AUTH_SECRET", source: "explicit" },
            { name: "WS_SECRET", source: "derived", value: KAT.ws },
            { name: "CRON_SECRET", source: "explicit" },
            { name: "HEALTH_SECRET", source: "derived", value: KAT.health },
            { name: "EMAIL_INTEGRATION_STATE_SECRET", source: "derived", value: KAT["email-integration-state"] },
            { name: "PAYMENT_ENCRYPTION_KEY", source: "explicit" },
            { name: "PAYMENT_ENCRYPTION_SALT", source: "missing" },
        ]);
        expect(JSON.stringify(sources)).not.toMatch(/"value":"(n|c|k)"/);
    });

    it("reports missing CRON_SECRET on Vercel and nothing derivable without APP_SECRET", () => {
        expect(describeSecretSources({ VERCEL: "1", APP_SECRET: V })).toContainEqual({ name: "CRON_SECRET", source: "missing" });
        expect(describeSecretSources({}).every((s) => s.source === "missing")).toBe(true);
    });
});

describe("warnIfDerivedEncryptionKeyInUse", () => {
    const DERIVED = { APP_SECRET: V };
    const EXPLICIT = { APP_SECRET: V, PAYMENT_ENCRYPTION_KEY: "legacy-master-key", PAYMENT_ENCRYPTION_SALT: "legacy-salt" };

    it("derived pair, no feature list → warns once, without values", () => {
        const log = vi.fn();
        expect(warnIfDerivedEncryptionKeyInUse(undefined, DERIVED, log)).toBe(true);
        expect(log).toHaveBeenCalledTimes(1);
        const message = String(log.mock.calls[0]![0]);
        expect(message).toContain("npm run secrets:print");
        expect(message).toContain("never change APP_SECRET");
        for (const secret of [V, KAT["payment-encryption-key"], KAT["payment-encryption-salt"]]) {
            expect(message).not.toContain(secret);
        }
    });

    it("derived pair, empty feature list → no warning", () => {
        const log = vi.fn();
        expect(warnIfDerivedEncryptionKeyInUse([], DERIVED, log)).toBe(false);
        expect(log).not.toHaveBeenCalled();
    });

    it("derived pair, named features → the warning names them", () => {
        const log = vi.fn();
        expect(warnIfDerivedEncryptionKeyInUse(["billing", "gmail"], DERIVED, log)).toBe(true);
        expect(String(log.mock.calls[0]![0])).toMatch(/billing, gmail/);
    });

    it.each([
        ["explicit pair", EXPLICIT],
        ["half-set pair", { APP_SECRET: V, PAYMENT_ENCRYPTION_KEY: "k" }],
        ["nothing set", {}],
    ])("%s → no warning", (_case, env) => {
        const log = vi.fn();
        expect(warnIfDerivedEncryptionKeyInUse(["billing"], env, log)).toBe(false);
        expect(log).not.toHaveBeenCalled();
    });

    it("rejected APP_SECRET → no warning and no rejection log (the startup report owns that error)", async () => {
        vi.resetModules();
        const fresh = await import("../server/appSecrets");
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const log = vi.fn();
        expect(fresh.warnIfDerivedEncryptionKeyInUse(["billing"], { APP_SECRET: "a".repeat(64) }, log)).toBe(false);
        expect(fresh.warnIfDerivedEncryptionKeyInUse(undefined, { APP_SECRET: "a".repeat(64) }, log)).toBe(false);
        expect(log).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });
});

describe("reportAppSecretStatus", () => {
    async function freshReport(env: Record<string, string>, opts?: { derivedKeyWarning?: boolean }) {
        vi.resetModules();
        const fresh = await import("../server/appSecrets");
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const log = { error: vi.fn(), warn: vi.fn() };
        fresh.reportAppSecretStatus(env, log, opts);
        // The accessor must not log the rejection a second time afterwards.
        fresh.getSessionSecret(env);
        return { log, error };
    }

    it("rejected APP_SECRET → exactly one error, no value, no derived-key warning", async () => {
        const bad = "a".repeat(64);
        const { log, error } = await freshReport({ APP_SECRET: bad });
        expect(log.error).toHaveBeenCalledTimes(1);
        expect(log.error).toHaveBeenCalledWith(REJECTED);
        expect(error).not.toHaveBeenCalled();
        expect(log.warn).not.toHaveBeenCalled();
        expect(JSON.stringify(log.error.mock.calls)).not.toContain(bad);
    });

    it("derived payment pair → one warning", async () => {
        const { log } = await freshReport({ APP_SECRET: V });
        expect(log.error).not.toHaveBeenCalled();
        expect(log.warn).toHaveBeenCalledTimes(1);
        expect(String(log.warn.mock.calls[0]![0])).toContain("PAYMENT_ENCRYPTION_KEY");
    });

    it("derivedKeyWarning: true → one warning (same as omitted)", async () => {
        const { log } = await freshReport({ APP_SECRET: V }, { derivedKeyWarning: true });
        expect(log.warn).toHaveBeenCalledTimes(1);
    });

    it("derivedKeyWarning: false → derived pair, no warning", async () => {
        const { log } = await freshReport({ APP_SECRET: V }, { derivedKeyWarning: false });
        expect(log.warn).not.toHaveBeenCalled();
        expect(log.error).not.toHaveBeenCalled();
    });

    it("derivedKeyWarning: false → a rejected APP_SECRET still logs its one error", async () => {
        const { log, error } = await freshReport({ APP_SECRET: "a".repeat(64) }, { derivedKeyWarning: false });
        expect(log.error).toHaveBeenCalledTimes(1);
        expect(log.error).toHaveBeenCalledWith(REJECTED);
        expect(error).not.toHaveBeenCalled();
        expect(log.warn).not.toHaveBeenCalled();
    });

    it("explicit pair or no APP_SECRET → silent", () => {
        const log = { error: vi.fn(), warn: vi.fn() };
        reportAppSecretStatus({ APP_SECRET: V, PAYMENT_ENCRYPTION_KEY: "k", PAYMENT_ENCRYPTION_SALT: "s" }, log);
        reportAppSecretStatus({}, log);
        expect(log.error).not.toHaveBeenCalled();
        expect(log.warn).not.toHaveBeenCalled();
    });
});

describe("window guard", () => {
    it("every getter returns undefined in a browser", () => {
        vi.stubGlobal("window", {});
        const env = { APP_SECRET: V, AUTH_SECRET: "a", WS_SECRET: "w", PAYMENT_ENCRYPTION_KEY: "k", PAYMENT_ENCRYPTION_SALT: "s" };
        expect(getSessionSecret(env)).toBeUndefined();
        expect(getInternalSecret("WS_SECRET", env)).toBeUndefined();
        expect(getInternalSecret("CRON_SECRET", env)).toBeUndefined();
        expect(getPaymentEncryptionKeys(env)).toBeUndefined();
        expect(getUnsubscribeLinkKey(env)).toBeUndefined();
        expect(describeSecretSources(env)).toEqual([]);
    });
});

// ---- Server-only import guard --------------------------------------------
const REPO_ROOT = join(__dirname, "..", "..", "..", "..");
const SKIP_DIRS = new Set(["node_modules", ".next", "dist", "coverage", ".turbo", "__tests__"]);
const IMPORTS_ACCESSOR = /from\s+["'][^"']*server\/appSecrets(\.ts)?["']|import\(\s*["'][^"']*server\/appSecrets/;
const USE_CLIENT = /^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/;

function listSourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        if (SKIP_DIRS.has(name)) return [];
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return listSourceFiles(path);
        return /\.(ts|tsx|js|jsx|mjs)$/.test(name) ? [path] : [];
    });
}

/** `index.*` barrels anywhere, plus top-level package entry files (e.g. helpers/server.ts). */
function isBarrel(file: string): boolean {
    const rel = relative(REPO_ROOT, file).replace(/\\/g, "/");
    return /(^|\/)index\.(ts|tsx|js|mjs)$/.test(rel) || /^packages\/[^/]+\/[^/]+\.(ts|tsx)$/.test(rel);
}

describe("appSecrets stays server-only", () => {
    it("the import pattern matches the deep-path import", () => {
        expect(IMPORTS_ACCESSOR.test('import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";')).toBe(true);
        expect(IMPORTS_ACCESSOR.test('export * from "./src/server/appSecrets";')).toBe(true);
        expect(USE_CLIENT.test('// note\n"use client";\nimport x from "y";')).toBe(true);
    });

    it("no \"use client\" file and no barrel imports or re-exports server/appSecrets", () => {
        const files = ["apps", "packages"].flatMap((top) => listSourceFiles(join(REPO_ROOT, top)));
        const clientFiles = files.filter((f) => USE_CLIENT.test(readFileSync(f, "utf8")));
        expect(clientFiles.length).toBeGreaterThan(0);

        const offenders = files
            .filter((f) => isBarrel(f) || clientFiles.includes(f))
            .filter((f) => IMPORTS_ACCESSOR.test(readFileSync(f, "utf8")))
            .map((f) => relative(REPO_ROOT, f));
        expect(offenders).toEqual([]);
    });
});
