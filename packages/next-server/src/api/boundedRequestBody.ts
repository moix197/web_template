/**
 * Request bodies read with a hard byte cap. `req.formData()` / `req.text()`
 * buffer the whole body, and a declared Content-Length can lie (or be absent on
 * a chunked body), so the cap is enforced on the stream while it is read.
 */
import { PUBLIC_HTTP_ERROR_BRAND } from "./handlers/publicHttpError";

export const BODY_LENGTH_REQUIRED_MESSAGE = "Content-Length is required";
export const BODY_TOO_LARGE_MESSAGE = "Request body is too large";

/** Provider webhook payloads are a few KB; anything near this is not a real event. */
export const WEBHOOK_MAX_BODY_BYTES = 1024 * 1024;

/**
 * Thrown when a body passes its byte cap. A branded public HTTP error, so a
 * throw from middleware (`bodyParse`) is answered as 413 `{ err, message }`.
 */
export class BodyTooLargeError extends Error {
    readonly [PUBLIC_HTTP_ERROR_BRAND] = true as const;
    readonly expose = true as const;
    readonly statusCode = 413;

    constructor() {
        super(BODY_TOO_LARGE_MESSAGE);
        this.name = "BodyTooLargeError";
    }
}

function jsonError(status: number, message: string): Response {
    return Response.json({ err: true, message }, { status });
}

interface DeclaredLengthOptions {
    tooLargeMessage?: string;
    /** false: a missing Content-Length passes (e.g. provider webhooks); the streamed cap still applies. */
    requireLength?: boolean;
}

/**
 * Early exit from the declared length: 411 when Content-Length is missing
 * (unless `requireLength: false`) or not a non-negative integer, 413 when it
 * exceeds `maxBytes`. Null = proceed (the streamed cap still applies).
 */
export function rejectDeclaredBodyLength(
    req: Request,
    maxBytes: number,
    { tooLargeMessage = BODY_TOO_LARGE_MESSAGE, requireLength = true }: DeclaredLengthOptions = {},
): Response | null {
    const raw = req.headers.get("content-length");
    if (raw === null) {
        return requireLength ? jsonError(411, BODY_LENGTH_REQUIRED_MESSAGE) : null;
    }
    if (!/^\d+$/.test(raw.trim())) return jsonError(411, BODY_LENGTH_REQUIRED_MESSAGE);
    if (Number(raw) > maxBytes) return jsonError(413, tooLargeMessage);
    return null;
}

/** 413 response for a `BodyTooLargeError`. */
export function bodyTooLargeResponse(message = BODY_TOO_LARGE_MESSAGE): Response {
    return jsonError(413, message);
}

function capStream(
    body: ReadableStream<Uint8Array>,
    maxBytes: number,
    onExceeded: () => void,
): ReadableStream<Uint8Array> {
    let seen = 0;
    return body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
                seen += chunk.byteLength;
                if (seen > maxBytes) {
                    onExceeded();
                    controller.error(new BodyTooLargeError());
                    return;
                }
                controller.enqueue(chunk);
            },
        }),
    );
}

/** Re-wraps the request body behind the byte cap; reads throw `BodyTooLargeError` past it. */
async function readCapped<T>(
    req: Request,
    maxBytes: number,
    read: (capped: Response) => Promise<T>,
): Promise<T> {
    let exceeded = false;
    const stream = req.body
        ? capStream(req.body, maxBytes, () => {
              exceeded = true;
          })
        : null;
    const contentType = req.headers.get("content-type");
    const capped = new Response(stream, {
        headers: contentType ? { "content-type": contentType } : {},
    });
    try {
        return await read(capped);
    } catch (error) {
        if (exceeded) throw new BodyTooLargeError();
        throw error;
    }
}

type RequestCtor = new (input: Request, init: RequestInit & { duplex: "half" }) => Request;

/**
 * The same request (same class, e.g. NextRequest: URL, method, headers,
 * cookies, signal) with its body stream capped at `maxBytes`: any later
 * `json()` / `text()` / `formData()` rejects with `BodyTooLargeError` past it.
 * A request without a body is returned as is.
 */
export function withCappedBody(req: Request, maxBytes: number): Request {
    if (!req.body) return req;
    const body = capStream(req.body, maxBytes, () => undefined);
    // Unchecked: `constructor` is typed Function; any Request subclass (e.g. NextRequest) accepts (Request, init).
    const Ctor = req.constructor as RequestCtor;
    return new Ctor(req, { body, duplex: "half" });
}

export function readBoundedFormData(req: Request, maxBytes: number): Promise<FormData> {
    return readCapped(req, maxBytes, (capped) => capped.formData());
}

export function readBoundedText(req: Request, maxBytes: number): Promise<string> {
    return readCapped(req, maxBytes, (capped) => capped.text());
}

/**
 * Raw webhook body (signature checks need the exact bytes) capped at
 * `WEBHOOK_MAX_BODY_BYTES`; a 413 `Response` instead when it is too large.
 * Content-Length is not required: providers may send chunked bodies.
 */
export async function readWebhookBody(req: Request): Promise<string | Response> {
    const rejection = rejectDeclaredBodyLength(req, WEBHOOK_MAX_BODY_BYTES, { requireLength: false });
    if (rejection) return rejection;
    try {
        return await readBoundedText(req, WEBHOOK_MAX_BODY_BYTES);
    } catch (error) {
        if (error instanceof BodyTooLargeError) return bodyTooLargeResponse();
        throw error;
    }
}
