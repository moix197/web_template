/**
 * Audit log retention (TTL on `createdAt`), from AUDIT_LOG_RETENTION_DAYS.
 * Pure and dependency-free so Mongoose models can import it.
 *
 * "Keep forever" is deliberately not supported: 0, negatives, non-integers and
 * values above the max fall back to the default with a warning (never a
 * silent disable).
 */

/** About 7 years. */
export const AUDIT_LOG_DEFAULT_RETENTION_DAYS = 2555;
/** 100 years: anything above is treated as a typo. */
export const AUDIT_LOG_MAX_RETENTION_DAYS = 36500;

const SECONDS_PER_DAY = 86_400;

/** Retention in days; unset/empty = default, invalid = default + warning. */
export function resolveAuditLogRetentionDays(
    raw: string | undefined,
    warn: (message: string) => void = console.warn
): number {
    if (raw === undefined || raw.trim() === "") return AUDIT_LOG_DEFAULT_RETENTION_DAYS;
    const days = Number(raw.trim());
    if (!Number.isInteger(days) || days < 1 || days > AUDIT_LOG_MAX_RETENTION_DAYS) {
        warn(
            `[auditLogs] Invalid AUDIT_LOG_RETENTION_DAYS "${raw}" (expected an integer 1..${AUDIT_LOG_MAX_RETENTION_DAYS}); ` +
                `using the default ${AUDIT_LOG_DEFAULT_RETENTION_DAYS} days.`
        );
        return AUDIT_LOG_DEFAULT_RETENTION_DAYS;
    }
    return days;
}

/** `expireAfterSeconds` for the audit TTL index. */
export function auditLogRetentionSeconds(raw: string | undefined = process.env.AUDIT_LOG_RETENTION_DAYS): number {
    return resolveAuditLogRetentionDays(raw) * SECONDS_PER_DAY;
}
