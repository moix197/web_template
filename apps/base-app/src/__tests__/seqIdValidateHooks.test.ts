/**
 * The `pre("validate")` hooks assign a per-tenant seqId, wrap seqId failures,
 * and (Expense, ShootSession) run sync validation / aggregate hooks. Real
 * Mongoose middleware runs; only `getNextSeqId` is mocked, so no DB is needed.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";

const { getNextSeqId } = vi.hoisted(() => ({ getNextSeqId: vi.fn() }));

vi.mock("../../../../packages/db/utils/seqId", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../../../../packages/db/utils/seqId")>();
    return { ...actual, getNextSeqId };
});

// Load the registry first: model files import it back, and loading one of them first leaves the registry with undefined entries.
import "@/data/models/models";
import Task from "@/data/models/Task.model";
import Expense from "@/data/models/Expense.model";
import ShootSession from "@/data/models/ShootSession.model";

const TENANT = new mongoose.Types.ObjectId();

function makeTask(overrides: Record<string, unknown> = {}) {
    return new Task({ tenantId: TENANT, title: "Task", ...overrides });
}

function makeExpense(overrides: Record<string, unknown> = {}) {
    return new Expense({
        tenantId: TENANT,
        title: "Gear",
        amount: 10,
        currency: "USD",
        cadence: "one_time",
        incurredAt: new Date("2026-01-01T00:00:00Z"),
        periodMonth: "2026-01",
        ...overrides,
    });
}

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
    getNextSeqId.mockReset();
});

describe("Task seqId validate hook", () => {
    it("assigns the next seqId to a new task without one", async () => {
        getNextSeqId.mockResolvedValue(5);
        const task = makeTask();

        await task.validate();

        expect(task.seqId).toBe(5);
        expect(getNextSeqId).toHaveBeenCalledTimes(1);
        expect(getNextSeqId).toHaveBeenCalledWith(
            expect.objectContaining({ category: "tasks" }),
        );
    });

    it("keeps an existing seqId and does not call getNextSeqId", async () => {
        const task = makeTask({ seqId: 9 });

        await task.validate();

        expect(task.seqId).toBe(9);
        expect(getNextSeqId).not.toHaveBeenCalled();
    });

    it("rejects with the wrapped message when getNextSeqId fails", async () => {
        getNextSeqId.mockRejectedValue(new Error("boom"));

        await expect(makeTask().validate()).rejects.toThrow(
            "Failed to generate seqId for task: boom",
        );
    });
});

describe("Expense validate hooks", () => {
    it("rejects parentModel without parent_id before generating a seqId", async () => {
        const expense = makeExpense({ parentModel: "Wedding" });

        await expect(expense.validate()).rejects.toThrow(
            "Both parentModel and parent_id are required together.",
        );
        expect(getNextSeqId).not.toHaveBeenCalled();
    });

    it("assigns the seqId when the parent pair is consistent", async () => {
        getNextSeqId.mockResolvedValue(3);
        const expense = makeExpense();

        await expense.validate();

        expect(expense.seqId).toBe(3);
        expect(getNextSeqId).toHaveBeenCalledWith(
            expect.objectContaining({ category: "expenses" }),
        );
    });

    it("rejects with the wrapped message when getNextSeqId fails", async () => {
        getNextSeqId.mockRejectedValue(new Error("boom"));

        await expect(makeExpense().validate()).rejects.toThrow(
            "Failed to generate seqId for expense: boom",
        );
    });
});

describe("ShootSession validate hooks", () => {
    it("assigns the seqId and computes aggregates", async () => {
        getNextSeqId.mockResolvedValue(7);
        const session = makeShootSession();

        await session.validate();

        expect(session.seqId).toBe(7);
        expect(session.totalHours).toBe(0);
    });

    it("rejects with the wrapped message when getNextSeqId fails", async () => {
        getNextSeqId.mockRejectedValue(new Error("boom"));

        await expect(makeShootSession().validate()).rejects.toThrow(
            "Failed to generate seqId for shoot session: boom",
        );
    });
});
