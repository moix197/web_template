import { describe, it, expect } from "vitest";
import { shouldReconnectAfterDisconnect } from "../utils/getClientSocket";

// Regression: a server-side disconnect (ban / membership change) must re-run the
// authenticated handshake instead of leaving the member without live updates.
describe("shouldReconnectAfterDisconnect", () => {
    it("reconnects only after a server-initiated disconnect", () => {
        expect(shouldReconnectAfterDisconnect("io server disconnect")).toBe(true);
        expect(shouldReconnectAfterDisconnect("io client disconnect")).toBe(false);
        expect(shouldReconnectAfterDisconnect("transport close")).toBe(false);
        expect(shouldReconnectAfterDisconnect("ping timeout")).toBe(false);
    });
});
