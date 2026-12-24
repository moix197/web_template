import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MongoError } from "mongodb";
import { retryOnWriteConflict } from "../writeConflict";

function makeConflict(): MongoError {
    const error = new MongoError("WriteConflict");
    error.addErrorLabel("TransientTransactionError");
    return error;
}

describe("retryOnWriteConflict", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it.each([
        ["the driver's error", makeConflict()],
        ["one passed on as the cause", new Error("Transaction failed: WriteConflict", { cause: makeConflict() })],
    ])("runs again after %s", async (_what, error) => {
        const run = vi.fn(async () => "saved").mockRejectedValueOnce(error);
        const result = retryOnWriteConflict(run);
        await vi.runAllTimersAsync();
        expect(await result).toBe("saved");
        expect(run).toHaveBeenCalledTimes(2);
    });

    it.each([
        ["any other error", new Error("no", { cause: new Error("why") })],
        ["another error of the driver", new MongoError("duplicate key")],
    ])("does not run again after %s", async (_what, error) => {
        const run = vi.fn().mockRejectedValue(error);
        await expect(retryOnWriteConflict(run)).rejects.toBe(error);
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("gives up after 8 attempts with the last error", async () => {
        const error = makeConflict();
        const run = vi.fn().mockRejectedValue(error);
        const refused = expect(retryOnWriteConflict(run)).rejects.toBe(error);
        await vi.runAllTimersAsync();
        await refused;
        expect(run).toHaveBeenCalledTimes(8);
    });
});
