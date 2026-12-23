import { describe, it, expect, vi, type Mock } from "vitest";
import { markAllNotificationsRead } from "../utils/markAllNotificationsRead";

const TENANT = "64b000000000000000000001";

function makeIds(count: number) {
    return Array.from({ length: count }, (_, i) => i.toString(16).padStart(24, "0"));
}

function sentBody(
    fetchFn: Mock<(url: string, init: { body: string }) => Promise<unknown>>,
    call: number,
): { ids: string[]; category: string; activeTenant: { _id: string } } {
    return JSON.parse(fetchFn.mock.calls[call]![1].body);
}

describe("markAllNotificationsRead", () => {
    it("sends ids in sequential chunks of at most 100", async () => {
        const fetchFn = vi.fn().mockResolvedValue({ ok: true, status: 200 });

        await markAllNotificationsRead({ ids: makeIds(250), activeTenantId: TENANT, fetchFn });

        expect(fetchFn).toHaveBeenCalledTimes(3);
        expect(sentBody(fetchFn, 0).ids).toHaveLength(100);
        expect(sentBody(fetchFn, 1).ids).toHaveLength(100);
        expect(sentBody(fetchFn, 2).ids).toHaveLength(50);
        expect(sentBody(fetchFn, 0)).toEqual(
            expect.objectContaining({ category: "notifications", activeTenant: { _id: TENANT } }),
        );
    });

    it("throws on a failed chunk and stops sending", async () => {
        const fetchFn = vi
            .fn()
            .mockResolvedValueOnce({ ok: true, status: 200 })
            .mockResolvedValueOnce({ ok: false, status: 400 });

        await expect(
            markAllNotificationsRead({ ids: makeIds(300), activeTenantId: TENANT, fetchFn }),
        ).rejects.toThrow("400");
        expect(fetchFn).toHaveBeenCalledTimes(2);
    });
});
