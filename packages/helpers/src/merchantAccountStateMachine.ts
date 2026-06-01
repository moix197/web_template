/**
 * merchantAccountStateMachine — pure helpers for merchant account connect/disconnect transitions.
 *
 * All comparisons use ConnectionStatusValues constants from statusTypes.ts (never raw strings).
 * Pure functions: no side effects, no mutation of inputs.
 *
 * ConnectionStatusValues is a readonly tuple: ["connected", "disconnected"]
 *   ConnectionStatusValues[0] === "connected"
 *   ConnectionStatusValues[1] === "disconnected"
 */
import { ConnectionStatusValues } from "./types/statusTypes";

// Alias constants so callers read clearly (no raw strings anywhere in this file)
const CONNECTED = ConnectionStatusValues[0]; // "connected"
const DISCONNECTED = ConnectionStatusValues[1]; // "disconnected"

/**
 * Returns true when the merchant account is in a state that allows connecting.
 * Only `"disconnected"` accounts can be connected.
 */
export function canConnect(currentStatus: string): boolean {
    return currentStatus === DISCONNECTED;
}

/**
 * Returns true when the merchant account is in a state that allows disconnecting.
 * Only `"connected"` accounts can be disconnected.
 */
export function canDisconnect(currentStatus: string): boolean {
    return currentStatus === CONNECTED;
}

/**
 * Pure state-transition function for connection validation results.
 *
 * - If `result.ok` is true → nextStatus is `"connected"`, no error.
 * - If `result.ok` is false → nextStatus stays at `currentStatus`
 *   (no regression: failure never forcibly changes status), error is
 *   `result.error ?? "Unknown provider error"`.
 *
 * Does NOT mutate the input `result` or `currentStatus`.
 */
export function applyConnectionResult(
    currentStatus: string,
    result: { ok: boolean; error?: string }
): { nextStatus: string; error?: string } {
    if (result.ok) {
        return { nextStatus: CONNECTED };
    }
    return {
        nextStatus: currentStatus,
        error: result.error ?? "Unknown provider error",
    };
}
