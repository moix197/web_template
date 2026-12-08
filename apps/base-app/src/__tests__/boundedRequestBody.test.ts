import { describe, it, expect } from "vitest";
import {
    BodyTooLargeError,
    readBoundedFormData,
    readBoundedText,
    readWebhookBody,
    rejectDeclaredBodyLength,
    WEBHOOK_MAX_BODY_BYTES,
} from "@/lib/boundedRequestBody";

// Chunked body (no Content-Length) that streams `total` bytes in 1 KiB chunks.
function chunkedRequest(total: number, headers: Record<string, string> = {}) {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
        pull(controller) {
            if (sent >= total) return controller.close();
            const n = Math.min(1024, total - sent);
            sent += n;
            controller.enqueue(new Uint8Array(n).fill(0x61));
        },
    });
    return {
        req: new Request("http://localhost/x", { method: "POST", body, headers, duplex: "half" } as RequestInit),
        sentBytes: () => sent,
    };
}

describe("rejectDeclaredBodyLength", () => {
    const req = (cl?: string) =>
        new Request("http://localhost/x", { method: "POST", body: "a", headers: cl ? { "content-length": cl } : {} });

    it("411 when missing or non-numeric, 413 when over the cap, null otherwise", () => {
        expect(rejectDeclaredBodyLength(new Request("http://localhost/x"), 10)?.status).toBe(411);
        expect(rejectDeclaredBodyLength(req("1e3"), 10)?.status).toBe(411);
        expect(rejectDeclaredBodyLength(req("-1"), 10)?.status).toBe(411);
        expect(rejectDeclaredBodyLength(req("11"), 10)?.status).toBe(413);
        expect(rejectDeclaredBodyLength(req("10"), 10)).toBeNull();
    });

    it("lets a missing length through when requireLength is false", () => {
        expect(rejectDeclaredBodyLength(new Request("http://localhost/x"), 10, { requireLength: false })).toBeNull();
    });
});

describe("streamed byte cap", () => {
    it("stops reading a chunked body past the cap", async () => {
        const { req, sentBytes } = chunkedRequest(10 * 1024 * 1024);

        await expect(readBoundedText(req, 4096)).rejects.toBeInstanceOf(BodyTooLargeError);
        expect(sentBytes()).toBeLessThan(64 * 1024);
    });

    it("reads a body under the cap unchanged", async () => {
        const { req } = chunkedRequest(2000);
        expect(await readBoundedText(req, 4096)).toHaveLength(2000);
    });

    it("parses multipart under the cap and rejects it over the cap", async () => {
        const form = new FormData();
        form.append("tenantId", "t1");
        form.append("file", new File([new Uint8Array(5000)], "f.bin"));
        const small = new Request("http://localhost/x", { method: "POST", body: form });
        expect((await readBoundedFormData(small, 64 * 1024)).get("tenantId")).toBe("t1");

        const big = new Request("http://localhost/x", { method: "POST", body: form });
        await expect(readBoundedFormData(big, 1024)).rejects.toBeInstanceOf(BodyTooLargeError);
    });
});

describe("readWebhookBody", () => {
    it("returns the raw text of a normal payload", async () => {
        const req = new Request("http://localhost/x", { method: "POST", body: '{"a":1}' });
        expect(await readWebhookBody(req)).toBe('{"a":1}');
    });

    it("answers 413 for a chunked body past the webhook cap", async () => {
        const { req } = chunkedRequest(WEBHOOK_MAX_BODY_BYTES + 1);
        const res = await readWebhookBody(req);
        expect(res).toBeInstanceOf(Response);
        expect((res as Response).status).toBe(413);
    });

    it("answers 413 for a declared oversized body without reading it", async () => {
        const req = new Request("http://localhost/x", {
            method: "POST",
            body: "x",
            headers: { "content-length": String(WEBHOOK_MAX_BODY_BYTES + 1) },
        });
        const res = await readWebhookBody(req);
        expect((res as Response).status).toBe(413);
        expect(req.bodyUsed).toBe(false);
    });
});
