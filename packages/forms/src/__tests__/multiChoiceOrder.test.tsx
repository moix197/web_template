// @vitest-environment jsdom
/** Multiple choices and switches save by themselves, in order with the other fields of the page. */
import { useEffect, type ButtonHTMLAttributes, type ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const queue = vi.hoisted(() => ({ waiting: [] as (() => Promise<unknown>)[] }));
vi.mock("@moix197/base-ui", () => ({ saveInOrder: (save: () => Promise<unknown>) => new Promise((resolve) => queue.waiting.push(() => save().then(resolve))),
    LoadingCont: () => null,
    TrueFalseWithIcons: () => null,
    TitleLg: () => null,
    SectionBorder: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    Switch: ({ checked, onCheckedChange, ...props }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> & { checked: boolean; onCheckedChange: (value: boolean) => void }) => <button role="switch" aria-checked={checked} onClick={() => onCheckedChange(!checked)} {...props} />,
}));
vi.mock("@moix197/dashboard", () => ({
    useDashboardData: (_category: string, setRows: (rows: object[]) => void) => useEffect(() => setRows([{ _id: "a", name: "Ann" }, { _id: "b", name: "Bob" }]), [setRows]),
}));
vi.mock("@moix197/forms", async () => ({ SimpleToggle: (await import("../components/SimpleToggle")).SimpleToggle }));
vi.mock("../components/InputSelectSearchable", () => ({ default: () => null }));

import InputMultiSelectSearchable from "../components/InputMultiSelectSearchable";
import { SimpleToggle } from "../components/SimpleToggle";
import { SimpleToggleList } from "../components/SimpleToggleList";

beforeEach(() => void (queue.waiting = []));
const runNext = () => act(async () => void (await queue.waiting.shift()!()));

it("waits for its turn before it saves", async () => {
    const cb = vi.fn(async () => ({ err: false }));
    const options = [{ value: "a", name: "Ann" }, { value: "b", name: "Bob" }];
    render(<InputMultiSelectSearchable name="people" value={["a", "b"]} setValue={vi.fn()} options={options} keyToUseAsValue="value" keyToDisplay="name" operationType="update" cb={cb} />);
    fireEvent.click(screen.getByRole("button", { name: /Ann/ }));
    expect(cb).not.toHaveBeenCalled();
    await runNext();
    expect(cb).toHaveBeenCalledWith({ people: ["b"] });
});

it("a switch waits for its turn too", async () => {
    const cb = vi.fn(async () => ({ err: false }));
    render(<SimpleToggle keyToToggle="isActive" cb={cb} />);
    const toggle = screen.getAllByRole("switch").at(-1)!;
    fireEvent.click(toggle);
    expect(cb).not.toHaveBeenCalled();
    await runNext();
    expect(cb).toHaveBeenCalledWith({ isActive: true });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
});

it("two quick switches of one list are both kept", async () => {
    const cb = vi.fn(async () => {});
    const none: string[] = [];
    render(<SimpleToggleList categoryName="people" valueToUpdate="_id" existingValues={none} cb={cb} />);
    screen.getAllByRole("switch").slice(-2).forEach((toggle) => fireEvent.click(toggle));
    await runNext();
    await runNext();
    expect(cb).toHaveBeenLastCalledWith({ people: ["a", "b"] });
});
