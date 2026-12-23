import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { JobProcessor, QueueJob } from "../types";

// BullMQ mock that behaves like the real one on the payload path: Queue.add
// stores JSON.stringify(data) in "Redis", the Worker hands JSON.parse(stored)
// to the processor.
const { redisStore, workerProcessors } = vi.hoisted(() => ({
    redisStore: [] as { queueName: string; name: string; json: string }[],
    workerProcessors: new Map<string, (job: unknown) => Promise<unknown>>(),
}));

vi.mock("bullmq", () => {
    function MockQueue(queueName: string) {
        return {
            name: queueName,
            add: vi.fn(async (name: string, data: unknown) => {
                redisStore.push({ queueName, name, json: JSON.stringify(data) });
            }),
            close: vi.fn().mockResolvedValue(undefined),
        };
    }
    function MockWorker(queueName: string, processor: (job: unknown) => Promise<unknown>) {
        workerProcessors.set(queueName, processor);
        return { on: vi.fn(), close: vi.fn().mockResolvedValue(undefined) };
    }
    return { Queue: MockQueue, Worker: MockWorker };
});

vi.mock("../connection", () => ({
    getRedisConnection: vi.fn().mockReturnValue({}),
    closeRedisConnection: vi.fn().mockResolvedValue(undefined),
}));

import { QueueManager } from "../QueueManager";

/** Mimics a bson ObjectId on the JSON path (toJSON returns the hex string). */
class FakeObjectId {
    constructor(private readonly hex: string) {}
    toJSON(): string {
        return this.hex;
    }
    toString(): string {
        return this.hex;
    }
}

const TENANT_HEX = "64b000000000000000000001";

function makeMongooseLikePayload(tenantId: unknown) {
    return {
        type: "AI_CLASSIFY",
        tenantId,
        incomingEmailId: new FakeObjectId("64b0000000000000000000aa"),
        receivedAt: new Date("2026-01-02T03:04:05.000Z"),
        optional: undefined,
        nested: { ids: [new FakeObjectId("64b0000000000000000000bb")] },
    };
}

async function runThroughBullmq(payload: object): Promise<unknown> {
    vi.stubEnv("QUEUE_DRIVER", "bullmq");
    let received: unknown;
    await QueueManager.initialize();
    QueueManager.registerWorker("ai_pipeline", (async (job: QueueJob) => {
        received = job.data;
    }) as JobProcessor);
    await QueueManager.addJob("ai_pipeline", "AI_CLASSIFY", payload);
    const stored = redisStore[redisStore.length - 1]!;
    await workerProcessors.get(stored.queueName)!({ name: stored.name, data: JSON.parse(stored.json) });
    await QueueManager.shutdown();
    return received;
}

async function runThroughInline(payload: object): Promise<unknown> {
    vi.stubEnv("QUEUE_DRIVER", "inline");
    let received: unknown;
    QueueManager.registerWorker("ai_pipeline", (async (job: QueueJob) => {
        received = job.data;
    }) as JobProcessor);
    await QueueManager.addJob("ai_pipeline", "AI_CLASSIFY", payload);
    await QueueManager.shutdown();
    return received;
}

beforeEach(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    redisStore.length = 0;
    workerProcessors.clear();
    await QueueManager.shutdown();
});

afterEach(async () => {
    await QueueManager.shutdown();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("job payload parity between the bullmq and inline drivers", () => {
    it.each([
        ["an ObjectId tenantId", new FakeObjectId(TENANT_HEX)],
        ["a string tenantId", TENANT_HEX],
    ])("processors receive identical plain JSON for %s", async (_label, tenantId) => {
        const viaBullmq = await runThroughBullmq(makeMongooseLikePayload(tenantId));
        const viaInline = await runThroughInline(makeMongooseLikePayload(tenantId));

        expect(viaInline).toStrictEqual(viaBullmq);
        expect(viaInline).toStrictEqual({
            type: "AI_CLASSIFY",
            tenantId: TENANT_HEX,
            incomingEmailId: "64b0000000000000000000aa",
            receivedAt: "2026-01-02T03:04:05.000Z",
            nested: { ids: ["64b0000000000000000000bb"] },
        });
    });

    it("inline processors cannot mutate the caller's payload", async () => {
        vi.stubEnv("QUEUE_DRIVER", "inline");
        const payload = { tenantId: TENANT_HEX, list: [1] };
        QueueManager.registerWorker("ai_pipeline", (async (job: QueueJob) => {
            (job.data as { list: number[] }).list.push(2);
        }) as JobProcessor);

        await QueueManager.addJob("ai_pipeline", "AI_CLASSIFY", payload);

        expect(payload.list).toEqual([1]);
    });
});
