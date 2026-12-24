/** Two quick changes of one person must not meet on the server, where they would count as two people. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { AutoSaveResult } from "@moix197/helpers";
import { useAutoSave } from "../hooks/useAutoSave";

type Save = { data: unknown; finish: (result: AutoSaveResult) => void };
let saves: Save[] = [];
const cb = (data: unknown) => new Promise<AutoSaveResult>((finish) => saves.push({ data, finish }));
const field = (name: string) => renderHook(() => useAutoSave<string>({ name, value: "old", operationType: "update", hasReceivedData: true, cb })).result.current;
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));

beforeEach(() => {
    vi.useFakeTimers();
    saves = [];
});
afterEach(async () => {
    saves.forEach(({ finish }) => finish({ err: false }));
    await vi.advanceTimersByTimeAsync(20_000);
    vi.useRealTimers();
});

describe("fields that save by themselves", () => {
    it("save one after the other, also when the first one fails", async () => {
        const [price, tax] = [field("price"), field("tax")];
        await act(async () => {
            void price.triggerSave("10");
            void tax.triggerSave("2");
        });
        await settle();
        expect(saves.map(({ data }) => data)).toEqual([{ price: "10" }]);
        saves[0]!.finish({ err: true, message: "no" });
        await settle();
        expect(saves.map(({ data }) => data)).toEqual([{ price: "10" }, { tax: "2" }]);
    });

    it("do not wait for ever for a save that hangs", async () => {
        const [price, tax] = [field("price"), field("tax")];
        await act(async () => {
            void price.triggerSave("10");
            void tax.triggerSave("2");
        });
        await act(() => vi.advanceTimersByTimeAsync(10_000));
        expect(saves).toHaveLength(2);
    });
});
