import { describe, it, expect, vi } from "vitest";
import { mongo } from "mongoose";
import { makeFakeModel } from "../../src/__tests__/fakes";

vi.mock("../crud", () => ({ insertDocument: vi.fn(async (_model: unknown, data: unknown) => data) }));

import { insertDocument } from "../crud";
import {
    auditLogInsertOperation,
    buildAuditLogEntry,
    normalizeAuditReason,
    parseAuditLogListQuery,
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
        const model = makeFakeModel();
        // A real (never connected) driver session, only compared by identity
        const client = new mongo.MongoClient("mongodb://127.0.0.1:1");
        const session = client.startSession();
        try {
            await writeAuditLog({ entry: makeAuditInput(), models: { auditLogs: model }, session });
            expect(insertDocument).toHaveBeenCalledWith(
                model,
                expect.objectContaining({ tenantId: SYSTEM }),
                undefined,
                session,
            );
        } finally {
            await session.endSession();
            await client.close();
        }
    });

    it("list query is pinned to the SYSTEM tenant with capped paging", () => {
        const q = parseAuditLogListQuery(
            new URLSearchParams({ targetTenantId: "64b000000000000000000001", action: "billing.invoice.void", _limit: "500", _offset: "50", tenantId: "64b0000000000000000000ff" }),
            SYSTEM,
        );
        expect(q).toEqual({
            filter: { tenantId: SYSTEM, targetTenantId: "64b000000000000000000001", action: "billing.invoice.void" },
            limit: 100,
            skip: 50,
        });
    });

    it.each([
        [{ targetTenantId: "nope" }],
        [{ targetId: '{"$ne":null}' }],
        [{ action: "$where" }],
        [{ from: "not-a-date" }],
        [{ _limit: "0" }],
        [{ _offset: "-1" }],
        [{ _offset: "10001" }],
    ])("list query rejects %j", (params) => {
        expect(() => parseAuditLogListQuery(new URLSearchParams(params), SYSTEM)).toThrow();
    });

    it("writeAuditLog writes nothing when the reason is missing", async () => {
        vi.mocked(insertDocument).mockClear();
        await expect(
            writeAuditLog({ entry: makeAuditInput({ reason: "" }), models: { auditLogs: makeFakeModel() } }),
        ).rejects.toThrow();
        expect(insertDocument).not.toHaveBeenCalled();
    });
});
