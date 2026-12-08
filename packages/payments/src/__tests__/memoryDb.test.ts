/** The in-memory db mirrors `@moix197/db` transactions (`addItemsWithTransaction`). */
import { describe, it, expect } from "vitest";
import { createMemoryDb } from "./memoryDb";

const ROW = "0000000000000000000000b1";

function db() {
    return createMemoryDb({ subscriptions: [{ _id: ROW, tenantId: "t", status: "active" }], auditLogs: [] });
}

describe("memoryDb addItemsWithTransaction", () => {
    it("a matched update that changes nothing aborts the transaction (modifiedCount === 0), inserts rolled back", async () => {
        const mem = db();
        await expect(mem.addItemsWithTransaction({
            models: {},
            operations: [
                { type: "insert", category: "auditLogs", data: { tenantId: "t" } },
                { type: "update", category: "subscriptions", filter: { _id: ROW, status: "active" }, update: { status: "active" } },
            ],
        })).rejects.toThrow(/Failed to update document in subscriptions/);
        expect(mem.tables.auditLogs).toEqual([]);
    });

    it("an update that matches nothing aborts", async () => {
        const mem = db();
        await expect(mem.addItemsWithTransaction({
            models: {},
            operations: [{ type: "update", category: "subscriptions", filter: { _id: ROW, status: "cancelled" }, update: { status: "expired" } }],
        })).rejects.toThrow(/Failed to update document/);
    });

    it("a real change commits", async () => {
        const mem = db();
        await mem.addItemsWithTransaction({
            models: {},
            operations: [{ type: "update", category: "subscriptions", filter: { _id: ROW, status: "active" }, update: { status: "cancelled" } }],
        });
        expect(mem.find("subscriptions", ROW)!.status).toBe("cancelled");
    });
});
