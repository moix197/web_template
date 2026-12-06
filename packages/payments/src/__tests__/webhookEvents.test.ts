import { describe, it, expect, vi } from "vitest";
import {
    isWebhookEventStale,
    claimWebhookEvent,
    releaseWebhookEvent,
    PAYPAL_WEBHOOK_MAX_AGE_MS,
} from "../helpers/webhookEvents";

const NOW = Date.parse("2026-12-06T12:00:00Z");

function makeEventModel(createImpl?: () => Promise<unknown>) {
    return {
        create: vi.fn(createImpl ?? (() => Promise.resolve({}))),
        deleteOne: vi.fn().mockResolvedValue({ deletedCount: 1 }),
    };
}

function makeClaimKey(eventModel: ReturnType<typeof makeEventModel>, overrides: Record<string, unknown> = {}) {
    return { eventModel, tenantId: "systemTenant1", provider: "paypal", eventId: "WH-123", ...overrides };
}

describe("isWebhookEventStale", () => {
    it("accepts a recent event", () => {
        expect(isWebhookEventStale("2026-12-06T11:00:00Z", { now: NOW })).toBe(false);
    });

    it("accepts an event right at the 3-day limit", () => {
        expect(isWebhookEventStale(new Date(NOW - PAYPAL_WEBHOOK_MAX_AGE_MS).toISOString(), { now: NOW })).toBe(false);
    });

    it("rejects an event older than 3 days", () => {
        expect(isWebhookEventStale(new Date(NOW - PAYPAL_WEBHOOK_MAX_AGE_MS - 1000).toISOString(), { now: NOW })).toBe(true);
    });

    it("rejects a missing or unparseable create_time", () => {
        expect(isWebhookEventStale(undefined, { now: NOW })).toBe(true);
        expect(isWebhookEventStale("not-a-date", { now: NOW })).toBe(true);
    });
});

describe("claimWebhookEvent", () => {
    it("returns true and inserts the event id the first time", async () => {
        const model = makeEventModel();
        await expect(claimWebhookEvent(makeClaimKey(model))).resolves.toBe(true);
        expect(model.create).toHaveBeenCalledWith(
            expect.objectContaining({ tenantId: "systemTenant1", provider: "paypal", eventId: "WH-123" })
        );
    });

    it("returns false for a duplicate event id (unique index hit)", async () => {
        const model = makeEventModel(() => Promise.reject(Object.assign(new Error("E11000"), { code: 11000 })));
        await expect(claimWebhookEvent(makeClaimKey(model))).resolves.toBe(false);
    });

    it("rethrows other DB errors", async () => {
        const model = makeEventModel(() => Promise.reject(new Error("ECONNREFUSED")));
        await expect(claimWebhookEvent(makeClaimKey(model))).rejects.toThrow("ECONNREFUSED");
    });

    it("throws without touching the DB when the event id is missing", async () => {
        const model = makeEventModel();
        await expect(claimWebhookEvent(makeClaimKey(model, { eventId: "" }))).rejects.toThrow(/event id/);
        expect(model.create).not.toHaveBeenCalled();
    });
});

describe("releaseWebhookEvent", () => {
    it("deletes the claim scoped to tenant, provider and event id", async () => {
        const model = makeEventModel();
        await releaseWebhookEvent(makeClaimKey(model));
        expect(model.deleteOne).toHaveBeenCalledWith({ tenantId: "systemTenant1", provider: "paypal", eventId: "WH-123" });
    });
});
