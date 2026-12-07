import { isSessionInvalidResponse } from "@moix197/helpers/src/sessionInvalid";

/**
 * Client side of the `session_invalid` contract. The shared fetch helpers
 * (`getCall` / `postCall`, used by `useDashboardData` and most components)
 * report every API response here; a 401 carrying `code: "session_invalid"`
 * (banned, deleted or expired session) runs the registered handler ONCE per
 * page load, so parallel failing requests cannot loop or stack sign-outs.
 * Nothing happens until an authenticated area registers a handler
 * (`SessionInvalidationListener` in @moix197/auth), so public pages are
 * unaffected. A plain 403 permission denial never matches.
 */
type SessionInvalidHandler = () => void;

let handler: SessionInvalidHandler | null = null;
let handled = false;

/** Registers (or clears with null) the action run when the session is invalidated. */
export function setSessionInvalidHandler(next: SessionInvalidHandler | null): void {
    handler = next;
}

/** Runs the handler at most once per page load; a no-op when none is registered. */
export function notifySessionInvalid(): void {
    if (handled || !handler) return;
    handled = true;
    handler();
}

/** Inspects one API response and triggers the sign-out handler on `session_invalid`. */
export function reportApiResponse(status: number, body: unknown): void {
    if (isSessionInvalidResponse(status, body)) notifySessionInvalid();
}

/** Test-only: clears the handler and the once-per-page latch. */
export function resetSessionInvalidationForTests(): void {
    handler = null;
    handled = false;
}
