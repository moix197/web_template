import { describe, it, expect, vi, beforeEach } from "vitest";
import { Types } from "mongoose";
import { executeSideEffects } from "../../addValuesFromConfig";
import type { processNotificationJob as processNotificationJobFn } from "../workers/notificationWorker";

type ProcessNotificationJob = typeof processNotificationJobFn;

// Queue not initialized (dev without Redis): the notification runs inline.
vi.mock("@moix197/queue/server", async () => ({
    QueueManager: { isInitialized: () => false, addJob: vi.fn() },
    toSerializedJobData: (data: unknown) => JSON.parse(JSON.stringify(data ?? {})),
}));
const processNotificationJob = vi.hoisted(() => vi.fn<ProcessNotificationJob>());
vi.mock("../workers/notificationWorker", () => ({ processNotificationJob }));
vi.mock("@moix197/db/server", () => ({ checkIfItemExistsOnDb: vi.fn(), addItemToDb: vi.fn() }));

describe("sendNotification inline fallback", () => {
    beforeEach(() => vi.clearAllMocks());

    it("passes the same JSON round-tripped payload a queued job would get", async () => {
        const tenantId = new Types.ObjectId("64b000000000000000000001");
        const createdAt = new Date("2026-06-01T00:00:00Z");
        const itemData = { _id: new Types.ObjectId("64b0000000000000000000a1"), tenantId, createdAt, skip: undefined };

        await executeSideEffects(
            [
                {
                    type: "sendNotification",
                    recipients: { type: "self" },
                    notification: { title: "t", message: "m", linkTo: { category: "tasks", itemId: "_id" } },
                    fromDbValues: [],
                },
            ],
            { itemData, models: {} },
        );

        expect(processNotificationJob).toHaveBeenCalledTimes(1);
        const [payload] = processNotificationJob.mock.calls[0]!;
        expect(payload.itemData).toEqual({
            _id: "64b0000000000000000000a1",
            tenantId: "64b000000000000000000001",
            createdAt: "2026-06-01T00:00:00.000Z",
        });
        expect(payload.itemData).not.toHaveProperty("skip");
    });
});
