// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

// The base-ui barrel pulls host-app modules; plain elements are enough here.
vi.mock("@moix197/base-ui", async () => ({
    Switch: ({ disabled, onCheckedChange }: { disabled?: boolean; onCheckedChange: (checked: boolean) => void }) => (
        <button role="switch" aria-checked="false" disabled={disabled} onClick={() => onCheckedChange(true)} />
    ),
    TitleXl: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
    SolidButton: () => null,
    LoadingCont: () => null,
    SaveStatusIndicator: () => null,
    TrueFalseWithIcons: () => null,
    saveInOrder: (save: () => Promise<unknown>) => save(),
    useAutoSave: vi.fn(),
    delay: vi.fn(),
}));
vi.mock("@moix197/notifications", () => ({ useNotificationActions: () => ({ showNotification: vi.fn() }) }));
vi.mock("../components/InputSelectSearchable", () => ({ default: () => null }));

import { BasicForm } from "../components/BasicForm";

async function clickSwitch(disabled: boolean) {
    const cb = vi.fn(async () => ({ err: false }));
    const status = { name: "status", type: "updateToggle", validation: "text", statusLabels: ["active", "inactive"], disabled } as const;
    render(<BasicForm formValues={[status]} operationType="update" existingValues={{ status: "active" }} cb={cb} />);
    await act(async () => void fireEvent.click(screen.getByRole("switch")));
    return cb;
}

afterEach(cleanup);

describe("the on/off switch of a record", () => {
    // Regression: someone who may only read the record could click it, and the server refused.
    it("cannot be clicked by someone who may only read the record", async () => {
        expect(await clickSwitch(true)).not.toHaveBeenCalled();
    });

    it("saves for someone who may change it", async () => {
        expect(await clickSwitch(false)).toHaveBeenCalledOnce();
    });
});
