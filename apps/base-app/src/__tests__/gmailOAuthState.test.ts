import { describe, it, expect, vi } from "vitest";
import jwt from "jsonwebtoken";
import { verifyGmailOAuthState } from "../lib/gmailOAuthState";

const SECRET = "test-state-secret";

function makeState(overrides: Record<string, unknown> = {}, secret = SECRET) {
    return jwt.sign(
        { tenantId: "tenant1", userTenantId: "ut1", nonce: "nonce-abc", ...overrides },
        secret,
        { expiresIn: 600 }
    );
}

function makeDeps(sessionUserTenantId: string | null = "ut1", bridgePending = true) {
    return {
        stateSecret: SECRET,
        getSessionUserTenantId: vi.fn().mockResolvedValue(sessionUserTenantId),
        isPendingGmailBridgeSession: vi.fn().mockResolvedValue(bridgePending),
    };
}

describe("verifyGmailOAuthState", () => {
    it("returns the state payload when nonce cookie and session user match", async () => {
        const deps = makeDeps();
        const result = await verifyGmailOAuthState(makeState(), "nonce-abc", deps);

        expect(result).toEqual(expect.objectContaining({ tenantId: "tenant1", userTenantId: "ut1" }));
        expect(deps.getSessionUserTenantId).toHaveBeenCalledWith("tenant1");
    });

    it("rejects when the nonce cookie is missing", async () => {
        const deps = makeDeps();
        await expect(verifyGmailOAuthState(makeState(), undefined, deps)).rejects.toThrow(/nonce/);
        expect(deps.getSessionUserTenantId).not.toHaveBeenCalled();
    });

    it("rejects when the nonce cookie does not match the state", async () => {
        const deps = makeDeps();
        await expect(verifyGmailOAuthState(makeState(), "other-nonce", deps)).rejects.toThrow(/nonce/);
        expect(deps.getSessionUserTenantId).not.toHaveBeenCalled();
    });

    it("rejects when the session user is a different userTenant", async () => {
        const deps = makeDeps("ut-attacker");
        await expect(verifyGmailOAuthState(makeState(), "nonce-abc", deps)).rejects.toThrow(/current user/);
    });

    it("rejects when the session user is not a member of the tenant", async () => {
        const deps = makeDeps(null);
        await expect(verifyGmailOAuthState(makeState(), "nonce-abc", deps)).rejects.toThrow(/current user/);
    });

    it("propagates session lookup failures (not logged in)", async () => {
        const deps = makeDeps();
        deps.getSessionUserTenantId.mockRejectedValue(new Error("Unauthorized"));
        await expect(verifyGmailOAuthState(makeState(), "nonce-abc", deps)).rejects.toThrow("Unauthorized");
    });

    it("rejects a state signed with another secret", async () => {
        const deps = makeDeps();
        await expect(verifyGmailOAuthState(makeState({}, "wrong"), "nonce-abc", deps)).rejects.toThrow();
        expect(deps.getSessionUserTenantId).not.toHaveBeenCalled();
    });

    it("rejects an expired state", async () => {
        const deps = makeDeps();
        const expired = jwt.sign(
            { tenantId: "tenant1", userTenantId: "ut1", nonce: "nonce-abc", exp: Math.floor(Date.now() / 1000) - 10 },
            SECRET
        );
        await expect(verifyGmailOAuthState(expired, "nonce-abc", deps)).rejects.toThrow(/expired/);
    });

    it("rejects a state missing the nonce claim", async () => {
        const deps = makeDeps();
        const noNonce = jwt.sign({ tenantId: "tenant1", userTenantId: "ut1" }, SECRET);
        await expect(verifyGmailOAuthState(noNonce, "", deps)).rejects.toThrow(/Malformed/);
    });

    it("fails closed when the state secret is not configured", async () => {
        const deps = { ...makeDeps(), stateSecret: undefined };
        await expect(verifyGmailOAuthState(makeState(), "nonce-abc", deps)).rejects.toThrow(/not configured/);
    });

    describe("PWA bridge flow (state carries loginSessionId)", () => {
        it("accepts a pending bridge session without nonce cookie or session", async () => {
            const deps = makeDeps(null, true);
            const result = await verifyGmailOAuthState(
                makeState({ loginSessionId: "bridge-1" }),
                undefined,
                deps
            );

            expect(result.loginSessionId).toBe("bridge-1");
            expect(deps.isPendingGmailBridgeSession).toHaveBeenCalledWith("bridge-1");
            expect(deps.getSessionUserTenantId).not.toHaveBeenCalled();
        });

        it("rejects when the bridge session is not pending (used, expired or unknown)", async () => {
            const deps = makeDeps("ut1", false);
            await expect(
                verifyGmailOAuthState(makeState({ loginSessionId: "bridge-1" }), "nonce-abc", deps)
            ).rejects.toThrow(/bridge/);
        });

        it("rejects a non-string loginSessionId", async () => {
            const deps = makeDeps();
            await expect(
                verifyGmailOAuthState(makeState({ loginSessionId: { $ne: null } }), "nonce-abc", deps)
            ).rejects.toThrow(/Malformed/);
            expect(deps.isPendingGmailBridgeSession).not.toHaveBeenCalled();
        });
    });
});
