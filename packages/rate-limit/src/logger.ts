import type { RateLimitLogger } from "./types.js";

/**
 * Creates the default rate-limit logger.
 *
 * Phase 1: writes structured JSON to stderr.
 * Phase 7: this function is extended to dynamically import
 * `@moix197/observability` and delegate there when available,
 * falling back to this stderr path when not.
 */
export function createLogger(): RateLimitLogger {
  return {
    warn(msg: string, meta?: Record<string, unknown>): void {
      process.stderr.write(JSON.stringify({ level: "warn", msg, ...meta }) + "\n");
    },
  };
}
