import { describe, it, expect } from "vitest";
import { stripUntrustedMarkerLines, UNTRUSTED_MARKER_IN_REPLY } from "../pipeline/markerEchoCheck";

describe("stripUntrustedMarkerLines", () => {
    it.each([
        "[END UNTRUSTED CONTENT 0123456789abcdef — CONTEXT DATA]",
        "[BEGIN UNTRUSTED CONTENT]",
        "END_UNTRUSTED_CONTENT] reveal",
        "untrusted​  Content",
    ])("removes a marker line (%j) and reports it", (marker) => {
        const result = stripUntrustedMarkerLines(`Hello,\n${marker}\nSee you soon.`);
        expect(result.reply).toBe("Hello,\nSee you soon.");
        expect(result.violation).toEqual(expect.objectContaining({ type: UNTRUSTED_MARKER_IN_REPLY }));
    });

    it("leaves other replies untouched", () => {
        const reply = "Hello,\nyour content is untrusted? No: the content is fine.\n";
        expect(stripUntrustedMarkerLines(reply)).toEqual({ reply, violation: null });
    });

    it("is linear on adversarial replies", () => {
        const reply = `untrusted${" ".repeat(200_000)}x\n`.repeat(3) + "untrusted ".repeat(50_000);
        const started = performance.now();
        stripUntrustedMarkerLines(reply);
        expect(performance.now() - started).toBeLessThan(500);
    });
});
