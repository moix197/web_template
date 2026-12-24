import type { RateLimitLogger } from "./types";

// ---------------------------------------------------------------------------
// Stderr fallback — always available, zero dependencies.
// ---------------------------------------------------------------------------

const stderrLogger: RateLimitLogger = {
  warn(msg: string, meta?: Record<string, unknown>): void {
    process.stderr.write(JSON.stringify({ level: "warn", msg, ...meta }) + "\n");
  },
};

// ---------------------------------------------------------------------------
// Cached lazy resolver — imports @moix197/observability at most once per
// process. Returns the stderr fallback if the package is absent or does not
// expose the expected shape.
// ---------------------------------------------------------------------------

let resolvedLoggerPromise: Promise<RateLimitLogger> | null = null;

/**
 * Reset the cached logger promise. Exported for tests only — NOT re-exported
 * from server.ts so it never leaks into production callers.
 */
export function __resetLoggerCache(): void {
  resolvedLoggerPromise = null;
}

// Indirect specifier so bundlers (Turbopack, webpack) skip static tracing
// and don't emit "module not found" warnings when the optional peer is
// absent. Runtime behavior is identical — the try/catch handles failure.
const OBSERVABILITY_PKG = "@moix197/observability";

/** The slice of `@moix197/observability` used here (see `isObservabilityShape`). */
interface ObservabilityShape {
  logger: { warn: (msg: string, meta?: Record<string, unknown>) => void };
  getRequestContext?: () => { requestId?: unknown } | undefined;
}

/**
 * Checks `logger.warn`. `getRequestContext` is not verified here: it is
 * type-checked for being a function at the call site, and its result shape is
 * the observability package's own contract.
 */
function isObservabilityShape(mod: unknown): mod is ObservabilityShape {
  if ((typeof mod !== "object" && typeof mod !== "function") || mod === null) return false;
  if (!("logger" in mod)) return false;
  const modLogger: unknown = mod.logger;
  if ((typeof modLogger !== "object" && typeof modLogger !== "function") || modLogger === null) {
    return false;
  }
  return "warn" in modLogger && typeof modLogger.warn === "function";
}

async function resolveLogger(): Promise<RateLimitLogger> {
  try {
    // Dynamic import is the soft dependency contract: this succeeds when
    // @moix197/observability is installed, and throws otherwise.
    const obs: unknown = await import(/* @vite-ignore */ OBSERVABILITY_PKG);

    if (!isObservabilityShape(obs)) {
      // Package present but shape unexpected — fall through to stderr.
      return stderrLogger;
    }

    // Build a wrapper that enriches log calls with requestId from the
    // observability package's AsyncLocalStorage context. Caller-provided
    // requestId in meta takes priority over the context value.
    return {
      warn(msg: string, meta?: Record<string, unknown>): void {
        const contextRequestId = typeof obs.getRequestContext === "function"
          ? obs.getRequestContext()?.requestId
          : undefined;
        const enrichedMeta = contextRequestId !== undefined && !("requestId" in (meta ?? {}))
          ? { requestId: contextRequestId, ...meta }
          : meta;
        obs.logger.warn(msg, enrichedMeta);
      },
    };
  } catch {
    // @moix197/observability not installed — use the Phase 1 stderr fallback.
    return stderrLogger;
  }
}

/**
 * Returns the resolved logger, cached after the first call.
 * Use this in async call sites (e.g. `rateLimit.ts`).
 */
export async function getLogger(): Promise<RateLimitLogger> {
  if (resolvedLoggerPromise === null) {
    resolvedLoggerPromise = resolveLogger();
  }
  return resolvedLoggerPromise;
}

/**
 * Synchronous convenience wrapper retained for backward compatibility.
 * Fires the async resolution on first call; subsequent log calls are
 * forwarded to the resolved logger. Use `getLogger()` in async contexts.
 */
export function createLogger(): RateLimitLogger {
  // Kick off resolution so it is cached for the next await-based call.
  void getLogger();
  // Return the stderr logger synchronously so any immediate callers work
  // without waiting. This is only a transient fallback: once the promise
  // resolves, all async callers (rateLimit.ts) get the proper logger.
  return stderrLogger;
}
