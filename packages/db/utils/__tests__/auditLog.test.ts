import { describe, it, expect, vi } from "vitest";

vi.mock("../crud", () => ({ insertDocument: vi.fn(async (_model: any, data: any) => data) }));

import { insertDocument } from "../crud";
import {
    auditLogInsertOperation,
    buildAuditLogEntry,
    normalizeAuditReason,
    writeAuditLog,
    type AuditLogInput,
} from "../auditLog";

const SYSTEM = "64b000000000000000000009";

function makeAuditInput(overrides: Partial<AuditLogInput> = {}): AuditLogInput {
    return {
        systemTenantId: SYSTEM,
        actorUserId: "64b0000000000000000000a1",
        actorRole: "owner",
        action: "billing.invoice.void",
        targetModel: "Invoice",
        targetId: "64b0000000000000000000c1",
        targetTenantId: "64b000000000000000000001",
        reason: "  duplicate invoice  ",
        before: { status: "pending" },
        after: { status: "void" },
        ...overrides,
    };
}

describe("audit log helpers", () => {
    it("builds a SYSTEM-tenant entry with a trimmed reason", () => {
        const entry = buildAuditLogEntry(makeAuditInput({ _id: "64b0000000000000000000f1" }));
        expect(entry).toEqual(
            expect.objectContaining({
                _id: "64b0000000000000000000f1",
                tenantId: SYSTEM,
                reason: "duplicate invoice",
                before: { status: "pending" },
                after: { status: "void" },
            }),
        );
        expect(entry).not.toHaveProperty("systemTenantId");
    });

    it.each([undefined, "", "   ", 42, "x".repeat(1001)])("rejects reason %j", (reason) => {
        expect(() => normalizeAuditReason(reason)).toThrow(/reason/);
    });

    it("rejects an entry without the system tenant id", () => {
        expect(() => buildAuditLogEntry(makeAuditInput({ systemTenantId: "" }))).toThrow();
    });

    it("returns a transaction insert operation on auditLogs", () => {
        const op = auditLogInsertOperation(makeAuditInput());
        expect(op).toEqual(
            expect.objectContaining({ type: "insert", category: "auditLogs", data: expect.objectContaining({ tenantId: SYSTEM }) }),
        );
    });

    it("writeAuditLog inserts into the auditLogs model and passes the session", async () => {
        const model = {};
        await writeAuditLog({ entry: makeAuditInput(), models: { auditLogs: model }, session: "s1" });
        expect(insertDocument).toHaveBeenCalledWith(
            model,
            expect.objectContaining({ tenantId: SYSTEM }),
            undefined,
            "s1",
        );
    });

    it("writeAuditLog writes nothing when the reason is missing", async () => {
        vi.mocked(insertDocument).mockClear();
        await expect(
            writeAuditLog({ entry: makeAuditInput({ reason: "" }), models: { auditLogs: {} } }),
        ).rejects.toThrow();
        expect(insertDocument).not.toHaveBeenCalled();
    });
});
