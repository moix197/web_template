import { describe, it, expect, vi } from "vitest";
import {
    AUDIT_LOG_DEFAULT_RETENTION_DAYS,
    auditLogRetentionSeconds,
    resolveAuditLogRetentionDays,
} from "../auditLogRetention";

describe("audit log retention", () => {
    it("defaults to about 7 years when unset or empty, without warning", () => {
        const warn = vi.fn();
        expect(resolveAuditLogRetentionDays(undefined, warn)).toBe(2555);
        expect(resolveAuditLogRetentionDays("  ", warn)).toBe(2555);
        expect(warn).not.toHaveBeenCalled();
    });

    it("accepts a positive integer number of days", () => {
        expect(resolveAuditLogRetentionDays("365", vi.fn())).toBe(365);
        expect(auditLogRetentionSeconds("2")).toBe(2 * 86_400);
    });

    it.each(["0", "-5", "1.5", "never", "forever", "36501"])(
        "falls back to the default with a warning for %j (never silently disabled)",
        (raw) => {
            const warn = vi.fn();
            expect(resolveAuditLogRetentionDays(raw, warn)).toBe(AUDIT_LOG_DEFAULT_RETENTION_DAYS);
            expect(warn).toHaveBeenCalledWith(expect.stringContaining("AUDIT_LOG_RETENTION_DAYS"));
        },
    );
});
