/** The shoot-session and task models' own validation and number hooks (core's: `seqIdValidateHooks.test.ts`). */
import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";

import { shootSessionModel } from "../../../../../packages/product/weddings/models/ShootSession.model";
import { taskModel } from "../../../../../packages/product/weddings/models/Task.model";

const nextSeqId = vi.fn();
const ShootSession = shootSessionModel({ nextSeqId, acceptUnpickedRecords: vi.fn() });
const Task = taskModel({ nextSeqId, acceptUnpickedRecords: vi.fn() });

const TENANT = new mongoose.Types.ObjectId();

function makeShootSession(overrides: Record<string, unknown> = {}) {
    return new ShootSession({
        tenantId: TENANT,
        scope: "weddings",
        scopeId: new mongoose.Types.ObjectId(),
        kind: "ceremony",
        ...overrides,
    });
}

beforeEach(() => {
    nextSeqId.mockReset();
});

describe("ShootSession validate hooks", () => {
    it("assigns the seqId and computes aggregates", async () => {
        nextSeqId.mockResolvedValue(7);
        const session = makeShootSession();

        await session.validate();

        expect(session.seqId).toBe(7);
        expect(session.totalHours).toBe(0);
    });

    it("rejects with the wrapped message when nextSeqId fails", async () => {
        nextSeqId.mockRejectedValue(new Error("boom"));

        await expect(makeShootSession().validate()).rejects.toThrow(
            "Failed to generate seqId for shoot session: boom",
        );
    });
});

describe("Task number hook", () => {
    const makeTask = (overrides: Record<string, unknown> = {}) => new Task({ tenantId: TENANT, title: "Task", ...overrides });

    it("assigns the next number of its category in its workspace", async () => {
        nextSeqId.mockResolvedValue(5);
        const task = makeTask();
        await task.validate();
        expect(task.seqId).toBe(5);
        expect(nextSeqId).toHaveBeenCalledExactlyOnceWith(TENANT, "tasks");
    });

    it("keeps an existing number", async () => {
        const task = makeTask({ seqId: 9 });
        await task.validate();
        expect(task.seqId).toBe(9);
        expect(nextSeqId).not.toHaveBeenCalled();
    });

    it("rejects with the wrapped message when no number can be had", async () => {
        nextSeqId.mockRejectedValue(new Error("boom"));
        await expect(makeTask().validate()).rejects.toThrow("Failed to generate seqId for task: boom");
    });
});
