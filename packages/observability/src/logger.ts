/**
 * Structured logger — server-only (uses process.stdout.write and imports
 * @moix197/next-server). Never import this from index.ts (client barrel).
 *
 * Output:
 * - Default:       JSON lines to process.stdout
 * - NODE_ENV=development: key=value pretty format to process.stdout
 *
 * ALS context: calls tryGetRequestContext() on each log call. When no ALS
 * scope is active (BullMQ worker, test, unauthenticated route), requestId
 * and tenantId are omitted from the entry entirely — they are never emitted
 * as undefined.
 */

import { tryGetRequestContext } from "@moix197/next-server";

const LEVELS = ["debug", "info", "warn", "error"] as const;
type Level = (typeof LEVELS)[number];

function levelIndex(level: Level): number {
    return LEVELS.indexOf(level);
}

function currentThreshold(): Level {
    const raw = (process.env.LOG_LEVEL ?? "info").toLowerCase();
    if ((LEVELS as readonly string[]).includes(raw)) {
        return raw as Level;
    }
    return "info";
}

function isDevelopment(): boolean {
    return process.env.NODE_ENV === "development";
}

function buildEntry(
    level: Level,
    message: string,
    meta?: Record<string, unknown>,
): Record<string, unknown> {
    const entry: Record<string, unknown> = {
        level,
        message,
        timestamp: new Date().toISOString(),
    };

    // Attach ALS context fields when available
    const ctx = tryGetRequestContext();
    if (ctx !== undefined) {
        entry["requestId"] = ctx.requestId;
        // Only attach tenantId when it is truthy
        if (ctx.tenantId) {
            entry["tenantId"] = ctx.tenantId;
        }
    }

    if (meta !== undefined) {
        Object.assign(entry, meta);
    }

    return entry;
}

function formatJson(entry: Record<string, unknown>): string {
    return JSON.stringify(entry) + "\n";
}

function formatPretty(entry: Record<string, unknown>): string {
    const { level, message, timestamp, ...rest } = entry;
    const prefix = `[${String(level).toUpperCase()}] ${String(timestamp)} ${String(message)}`;
    const pairs = Object.entries(rest)
        .map(([k, v]) => `${k}=${String(v)}`)
        .join(" ");
    return pairs ? `${prefix} ${pairs}\n` : `${prefix}\n`;
}

function emit(entry: Record<string, unknown>): void {
    const line = isDevelopment() ? formatPretty(entry) : formatJson(entry);
    process.stdout.write(line);
}

function log(level: Level, message: string, meta?: Record<string, unknown>): void {
    if (levelIndex(level) < levelIndex(currentThreshold())) return;
    const entry = buildEntry(level, message, meta);
    emit(entry);
}

export const logger = {
    debug(message: string, meta?: Record<string, unknown>): void {
        log("debug", message, meta);
    },
    info(message: string, meta?: Record<string, unknown>): void {
        log("info", message, meta);
    },
    warn(message: string, meta?: Record<string, unknown>): void {
        log("warn", message, meta);
    },
    error(message: string, meta?: Record<string, unknown>): void {
        log("error", message, meta);
    },
};
