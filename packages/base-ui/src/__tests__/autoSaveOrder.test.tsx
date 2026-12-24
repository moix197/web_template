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

    it("save a change that is undone while its save still runs", async () => {
        const price = field("price");
        await act(async () => {
            void price.triggerSave("10");
            void price.triggerSave("10");
            void price.triggerSave("old");
        });
        await settle();
        saves[0]!.finish({ err: false });
        await settle();
        expect(saves.map(({ data }) => data)).toEqual([{ price: "10" }, { price: "old" }]);
    });

    it("can try the same value again after a save that failed", async () => {
        const price = field("price");
        await act(async () => void price.triggerSave("10"));
        saves[0]!.finish({ err: true, message: "no" });
        await settle();
        await act(async () => void price.triggerSave("10"));
        expect(saves).toHaveLength(2);
    });

    it("warn before the page is left only while one still waits for another", async () => {
        const isWarned = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
        const [price, tax] = [field("price"), field("tax")];
        await act(async () => void price.triggerSave("10"));
        expect(isWarned()).toBe(false);
        await act(async () => void tax.triggerSave("2"));
        expect(isWarned()).toBe(true);
        saves[0]!.finish({ err: false });
        await settle();
        expect(isWarned()).toBe(false);
    });
});
