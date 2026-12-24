// @vitest-environment jsdom
/** A multiple choice saves by itself, in order with the other fields of the page. */
import { expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const queue = vi.hoisted(() => ({ waiting: [] as (() => Promise<unknown>)[] }));
vi.mock("@moix197/base-ui", () => ({ saveInOrder: (save: () => Promise<unknown>) => void queue.waiting.push(save) }));
vi.mock("../components/InputSelectSearchable", () => ({ default: () => null }));

import InputMultiSelectSearchable from "../components/InputMultiSelectSearchable";

it("waits for its turn before it saves", async () => {
    const cb = vi.fn(async () => ({ err: false }));
    const options = [{ value: "a", name: "Ann" }, { value: "b", name: "Bob" }];
    render(<InputMultiSelectSearchable name="people" value={["a", "b"]} setValue={vi.fn()} options={options} keyToUseAsValue="value" keyToDisplay="name" operationType="update" cb={cb} />);
    fireEvent.click(screen.getByRole("button", { name: /Ann/ }));
    expect(cb).not.toHaveBeenCalled();
    await act(async () => void (await queue.waiting[0]!()));
    expect(cb).toHaveBeenCalledWith({ people: ["b"] });
});
