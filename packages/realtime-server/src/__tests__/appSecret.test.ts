import { describe, it, expect } from "vitest";
import { deriveAppSecret, isUsableAppSecret, resolveWsSecret } from "../appSecret";

// KAT: computed once with crypto.hkdfSync("sha256", V, "app-secret-v1", label, 32).
// Identical to the block in packages/helpers/src/__tests__/appSecrets.test.ts (the twin).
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

describe("deriveAppSecret (KAT, twin of @moix197/helpers)", () => {
    it.each(Object.entries(KAT))("label %s → known answer", (label, expected) => {
        expect(deriveAppSecret(V, label)).toBe(expected);
    });

    it("trims the input secret before deriving", () => {
        expect(deriveAppSecret(`  ${V}\n`, "ws")).toBe(KAT.ws);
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

describe("resolveWsSecret (Invariant: explicit never overridden; derived matches the app)", () => {
    it("explicit WS_SECRET wins, trimmed (requireWsSecret semantics)", () => {
        const x40 = "x".repeat(40);
        expect(resolveWsSecret({ WS_SECRET: `  ${x40}  `, APP_SECRET: V })).toBe(x40);
    });

    it("WS_SECRET unset + usable APP_SECRET → derived ws KAT", () => {
        expect(resolveWsSecret({ APP_SECRET: V })).toBe(KAT.ws);
        expect(resolveWsSecret({ WS_SECRET: "   ", APP_SECRET: V })).toBe(KAT.ws);
    });

    it("explicit weak WS_SECRET throws, with no fallback to APP_SECRET", () => {
        expect(() => resolveWsSecret({ WS_SECRET: "short", APP_SECRET: V })).toThrow(/WS_SECRET/);
    });

    it("unusable APP_SECRET throws naming the rejection, never the value", () => {
        const weak = "a".repeat(64);
        let message = "";
        try {
            resolveWsSecret({ APP_SECRET: weak });
        } catch (e) {
            message = (e as Error).message;
        }
        expect(message).toMatch(/APP_SECRET is set but rejected/);
        expect(message).not.toContain(weak);
    });

    it("neither set → throws", () => {
        expect(() => resolveWsSecret({})).toThrow(/WS_SECRET/);
        expect(() => resolveWsSecret({ WS_SECRET: "", APP_SECRET: "" })).toThrow(/WS_SECRET/);
    });
});
