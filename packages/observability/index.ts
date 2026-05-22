/**
 * Client-safe barrel for @moix197/observability.
 *
 * Exports only pure, Node-free utilities. No process, no crypto,
 * no @moix197/next-server — safe for browser/edge import graphs.
 */
export { sanitizeObject, sanitizeWebhookPayload, PII_STRIP_FIELDS } from "./src/sanitize";
