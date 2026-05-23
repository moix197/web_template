/**
 * Ambient type declarations for the optional peer `@moix197/observability`.
 *
 * This package is in parallel development and may not be present in all
 * environments. The rate-limit logger resolves it via a dynamic import
 * guarded by a try/catch. These declarations exist solely to satisfy
 * TypeScript — the runtime soft-import handles the absent-package case.
 *
 * TODO: remove this file when `packages/observability/` lands in the
 * workspace and exposes its own types.
 */
declare module "@moix197/observability" {
  export const logger: {
    warn(msg: string, meta?: Record<string, unknown>): void;
  };
  export function getRequestContext(): { requestId?: string } | null | undefined;
}
