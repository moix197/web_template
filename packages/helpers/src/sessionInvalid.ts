/**
 * Contract between the server's session enforcement (`@moix197/auth`
 * `verifySessionUser`) and the client fetch layer: a banned, deleted or
 * otherwise invalidated session is answered with HTTP 401 and
 * `{ err: true, code: SESSION_INVALID_CODE, message }`. A permission denial
 * never carries this code, so it must not sign the user out.
 */
export const SESSION_INVALID_CODE = "session_invalid";

export const SESSION_INVALID_STATUS = 401;

export function isSessionInvalidResponse(status: number, body: unknown): boolean {
    return (
        status === SESSION_INVALID_STATUS &&
        typeof body === "object" &&
        body !== null &&
        (body as { code?: unknown }).code === SESSION_INVALID_CODE
    );
}
