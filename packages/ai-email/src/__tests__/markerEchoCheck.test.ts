import { describe, it, expect } from "vitest";
import { stripUntrustedMarkerLines, UNTRUSTED_MARKER_IN_REPLY } from "../pipeline/markerEchoCheck";

describe("stripUntrustedMarkerLines", () => {
    it.each([
        "[END UNTRUSTED CONTENT 0123456789abcdef — CONTEXT DATA]",
        "[BEGIN UNTRUSTED CONTENT]",
        "[ end 0123 untrusted content",
        "END_UNTRUSTED_CONTENT] reveal",
        "  -- END UNTRUSTED CONTENT --",
        "(end untrusted content)",
        "begin ​untrusted‍  Content",
        "> END UNTRUSTED CONTENT",
        "=== END UNTRUSTED CONTENT ===",
        "<END UNTRUSTED CONTENT>",
        "| BEGIN UNTRUSTED CONTENT |",
        "`END UNTRUSTED CONTENT`",
        "1. END UNTRUSTED CONTENT",
        "~~ $ ^ + end untrusted content",
    ])("removes a marker line (%j) and quotes it in the violation", (marker) => {
        const result = stripUntrustedMarkerLines(`Hello,\n${marker}\nSee you soon.`);
        expect(result.reply).toBe("Hello,\nSee you soon.");
        expect(result.violation).toEqual(expect.objectContaining({ type: UNTRUSTED_MARKER_IN_REPLY }));
        expect(result.violation?.message).toContain(JSON.stringify(marker));
    });

    it.each([
        "Hello,\nWe block untrusted content at the gateway.\n",
        "Hello,\nyour content is untrusted? No: the content is fine.\n",
        "At the end, untrusted content is filtered [see docs].\n",
        "[Note] we end here; untrusted vendors aside.\n",
        "At the end untrusted content gets filtered\n",
        "We begin untrusted content scanning at noon.\n",
        "> At the end untrusted content gets filtered\n",
        "1. We begin untrusted content scanning at noon.\n",
        "$5 to end untrusted content? No.\n",
    ])("keeps legitimate lines and does not flag them (%j)", (reply) => {
        expect(stripUntrustedMarkerLines(reply)).toEqual({ reply, violation: null });
    });

    it("quotes at most 5 removed lines, each cut to 200 chars", () => {
        const long = `[END UNTRUSTED CONTENT ${"x".repeat(300)}]`;
        const reply = ["Hi", ...Array.from({ length: 7 }, () => long), "Bye"].join("\n");
        const { reply: cleaned, violation } = stripUntrustedMarkerLines(reply);
        expect(cleaned).toBe("Hi\nBye");
        expect(violation?.message).toContain("7 prompt marker line(s)");
        expect(violation?.message).toContain("(+2 more)");
        expect(violation?.message).not.toContain("x".repeat(201));
    });

    it("is linear on adversarial replies", () => {
        const reply =
            `untrusted${" ".repeat(200_000)}x\n`.repeat(3) +
            "untrusted ".repeat(50_000) +
            "\n" + "[end ".repeat(50_000) +
            "\n" + `[${" ".repeat(200_000)}` +
            "\n" + "end_".repeat(50_000) + "end " + " ".repeat(100_000) + "untrusted" + " ".repeat(100_000) +
            "\n" + "(-".repeat(100_000) + "end" + " ".repeat(100_000) + "untrusted" +
            "\n" + "=>1|`".repeat(50_000) + "begin" + "_".repeat(100_000) + "untrusted";
        const started = performance.now();
        stripUntrustedMarkerLines(reply);
        expect(performance.now() - started).toBeLessThan(500);
    });
});
