/**
 * Server barrel for @moix197/observability.
 *
 * Re-exports everything from the client barrel plus server-only
 * utilities (logger, and in Phase 2: circuitBreaker, trackDuration).
 *
 * Never import this file from a client component or any module that
 * runs in the browser — it transitively imports Node.js APIs.
 */
export * from "./index";
export { logger } from "./src/logger";
export { circuitBreaker, execute, getState, resetForTesting, CircuitOpenError } from "./src/circuitBreaker";
export { trackDuration } from "./src/trackDuration";
