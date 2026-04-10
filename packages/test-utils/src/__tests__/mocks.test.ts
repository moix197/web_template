import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    makeDbMocks,
    resetDbMocks,
    getLastCallArg,
    expectCalledWith,
    expectIdempotent,
} from "../mocks";

describe("mocks/makeDbMocks", () => {
    it("returns four independent vi.fn() instances", () => {
        const mocks = makeDbMocks();
        expect(vi.isMockFunction(mocks.getDataFromDb)).toBe(true);
        expect(vi.isMockFunction(mocks.addItemToDb)).toBe(true);
        expect(vi.isMockFunction(mocks.updateItemFromDb)).toBe(true);
        expect(vi.isMockFunction(mocks.deleteItemFromDb)).toBe(true);
        // distinct instances
        expect(mocks.getDataFromDb).not.toBe(mocks.addItemToDb);
    });

    it("wires optional default resolved values", async () => {
        const mocks = makeDbMocks({
            getDataFromDb: { _id: "seed", tenantId: "t1" },
            addItemToDb: { _id: "new" },
        });
        const fetched = await mocks.getDataFromDb({} as never);
        expect(fetched).toEqual({ _id: "seed", tenantId: "t1" });

        const inserted = await mocks.addItemToDb({} as never);
        expect(inserted).toEqual({ _id: "new" });
    });

    it("leaves unspecified mocks returning undefined by default", async () => {
        const mocks = makeDbMocks();
        const result = await mocks.getDataFromDb({} as never);
        expect(result).toBeUndefined();
    });

    it("resetDbMocks clears call history across the bundle", async () => {
        const mocks = makeDbMocks();
        await mocks.getDataFromDb({} as never);
        await mocks.addItemToDb({} as never);
        expect(mocks.getDataFromDb).toHaveBeenCalledTimes(1);
        expect(mocks.addItemToDb).toHaveBeenCalledTimes(1);

        resetDbMocks(mocks);

        expect(mocks.getDataFromDb).not.toHaveBeenCalled();
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
    });
});

describe("mocks/callInspection", () => {
    describe("getLastCallArg", () => {
        it("returns the first argument of the most recent call by default", () => {
            const mock = vi.fn();
            mock({ a: 1 });
            mock({ b: 2 });
            expect(getLastCallArg(mock)).toEqual({ b: 2 });
        });

        it("honors a custom argument index", () => {
            const mock = vi.fn();
            mock("first", "second", "third");
            expect(getLastCallArg(mock, 2)).toBe("third");
        });

        it("throws with a clear message when the mock was never called", () => {
            const mock = vi.fn();
            expect(() => getLastCallArg(mock)).toThrow(
                /mock has not been called/,
            );
        });
    });

    describe("expectCalledWith", () => {
        it("passes when the mock was called with matching args", () => {
            const mock = vi.fn();
            mock({ category: "invoices", amount: 100 });
            expect(() =>
                expectCalledWith(
                    mock,
                    expect.objectContaining({ category: "invoices" }),
                ),
            ).not.toThrow();
        });

        it("throws an assertion error when the args don't match", () => {
            const mock = vi.fn();
            mock({ category: "invoices" });
            expect(() =>
                expectCalledWith(
                    mock,
                    expect.objectContaining({ category: "transactions" }),
                ),
            ).toThrow();
        });
    });
});

describe("mocks/expectIdempotent", () => {
    it("passes for an idempotent function", async () => {
        const writeMock = vi.fn();
        // Simulates: first call writes, replays see existing record and skip
        let hasWritten = false;
        const fn = async (_input: string) => {
            if (!hasWritten) {
                writeMock({ data: _input });
                hasWritten = true;
            }
        };
        await expect(
            expectIdempotent(fn, "payload", { writeMocks: [writeMock] }),
        ).resolves.toBeUndefined();
        // Write happened exactly once even though fn ran twice
        expect(writeMock).toHaveBeenCalledTimes(1);
    });

    it("throws when the function writes on every call (not idempotent)", async () => {
        const writeMock = vi.fn();
        const fn = async (input: string) => {
            writeMock({ data: input });
        };
        await expect(
            expectIdempotent(fn, "payload", { writeMocks: [writeMock] }),
        ).rejects.toThrow(/not idempotent/);
    });

    it("honors a custom times count", async () => {
        const writeMock = vi.fn();
        let calls = 0;
        const fn = async () => {
            calls += 1;
            if (calls === 1) writeMock();
        };
        await expect(
            expectIdempotent(fn, null, { writeMocks: [writeMock], times: 5 }),
        ).resolves.toBeUndefined();
        expect(calls).toBe(5);
    });

    it("rejects times < 2", async () => {
        await expect(
            expectIdempotent(async () => undefined, null, { times: 1 }),
        ).rejects.toThrow(/at least 2/);
    });

    it("defaults to a smoke-check with no writeMocks", async () => {
        let runs = 0;
        await expectIdempotent(async () => {
            runs += 1;
        }, null);
        expect(runs).toBe(2);
    });
});

describe("mocks — beforeEach reset pattern", () => {
    const mocks = makeDbMocks();
    beforeEach(() => resetDbMocks(mocks));

    it("first case sees clean mocks", () => {
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
        mocks.addItemToDb({} as never);
    });

    it("second case also sees clean mocks", () => {
        expect(mocks.addItemToDb).not.toHaveBeenCalled();
    });
});
