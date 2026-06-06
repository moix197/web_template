import { describe, it, expect } from "vitest";
import {
    canConnect,
    canDisconnect,
    applyConnectionResult,
} from "../merchantAccountStateMachine";
import { ConnectionStatusValues } from "../types/statusTypes";

// Typed constants — never raw strings in tests either
const CONNECTED = ConnectionStatusValues[0]; // "connected"
const DISCONNECTED = ConnectionStatusValues[1]; // "disconnected"

// Fixture factory — always includes tenantId
function makeAccount(overrides?: Partial<{ _id: string; tenantId: string; status: string }>) {
    return {
        _id: "acc_001",
        tenantId: "tenant_system_001",
        status: DISCONNECTED,
        provider: "mercadopago",
        ...overrides,
    };
}

// =========================================================================
// canConnect
// =========================================================================
describe("canConnect", () => {
    it("returns true when status is disconnected", () => {
        const account = makeAccount({ status: DISCONNECTED });
        expect(canConnect(account.status)).toBe(true);
    });

    it("returns false when status is connected", () => {
        const account = makeAccount({ status: CONNECTED });
        expect(canConnect(account.status)).toBe(false);
    });

    it("returns false for unknown status strings", () => {
        expect(canConnect("pending")).toBe(false);
        expect(canConnect("unknown_xyz")).toBe(false);
        expect(canConnect("")).toBe(false);
    });
});

// =========================================================================
// canDisconnect
// =========================================================================
describe("canDisconnect", () => {
    it("returns true when status is connected", () => {
        const account = makeAccount({ status: CONNECTED });
        expect(canDisconnect(account.status)).toBe(true);
    });

    it("returns false when status is disconnected", () => {
        const account = makeAccount({ status: DISCONNECTED });
        expect(canDisconnect(account.status)).toBe(false);
    });

    it("returns false for unknown status strings", () => {
        expect(canDisconnect("pending")).toBe(false);
        expect(canDisconnect("unknown_xyz")).toBe(false);
        expect(canDisconnect("")).toBe(false);
    });
});

// =========================================================================
// applyConnectionResult
// =========================================================================
describe("applyConnectionResult", () => {
    it("success path: result.ok = true → nextStatus is connected, no error field", () => {
        const result = applyConnectionResult(DISCONNECTED, { ok: true });
        expect(result.nextStatus).toBe(CONNECTED);
        expect(result.error).toBeUndefined();
    });

    it("no-op same-state: connected + result.ok = true → still returns connected", () => {
        const result = applyConnectionResult(CONNECTED, { ok: true });
        expect(result.nextStatus).toBe(CONNECTED);
        expect(result.error).toBeUndefined();
    });

    it("failure path (disconnected→stays disconnected): result.ok = false, error provided", () => {
        const result = applyConnectionResult(DISCONNECTED, { ok: false, error: "bad token" });
        expect(result.nextStatus).toBe(DISCONNECTED);
        expect(result.error).toBe("bad token");
    });

    it("failure path (connected→stays connected, no regression): result.ok = false keeps connected", () => {
        const result = applyConnectionResult(CONNECTED, { ok: false, error: "network error" });
        expect(result.nextStatus).toBe(CONNECTED);
        expect(result.error).toBe("network error");
    });

    it("failure with no error message falls back to 'Unknown provider error'", () => {
        const result = applyConnectionResult(DISCONNECTED, { ok: false });
        expect(result.nextStatus).toBe(DISCONNECTED);
        expect(result.error).toBe("Unknown provider error");
    });

    it("side-effect suppression: applyConnectionResult does NOT mutate the input result", () => {
        const inputResult = { ok: false, error: "original error" };
        const currentStatus = DISCONNECTED;
        applyConnectionResult(currentStatus, inputResult);
        // result object unchanged
        expect(inputResult.ok).toBe(false);
        expect(inputResult.error).toBe("original error");
        // currentStatus variable unchanged (strings are immutable in JS, but assert for documentation)
        expect(currentStatus).toBe(DISCONNECTED);
    });

    it("side-effect suppression: applyConnectionResult does NOT mutate the input result on success", () => {
        const inputResult = { ok: true };
        const currentStatus = DISCONNECTED;
        applyConnectionResult(currentStatus, inputResult);
        expect(inputResult.ok).toBe(true);
        expect(currentStatus).toBe(DISCONNECTED);
    });
});
