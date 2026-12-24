// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";

// The base-ui barrel pulls host-app modules: take the real field parts one by one.
vi.mock("@moix197/base-ui", async () => {
    const select = await import("@moix197/base-ui/src/components/ui/select");
    return {
        ...select,
        ShadcnSelect: select.Select,
        ...(await import("@moix197/base-ui/src/components/ui/label")),
        ...(await import("@moix197/base-ui/src/components/ui/input")),
        ...(await import("@moix197/base-ui/src/components/ui/textarea")),
        ...(await import("@moix197/base-ui/src/components/forms/Combobox")),
        ...(await import("@moix197/base-ui/src/components/forms/DatePicker")),
        ...(await import("@moix197/base-ui/src/hooks/useAutoSave")),
        LoadingCont: () => null,
        SaveStatusIndicator: () => null,
        TrueFalseWithIcons: () => null,
        ...(await import("@moix197/base-ui/src/components/ui/switch")),
        SolidButton: ({ children, ...props }: ComponentProps<"button"> & { children: ReactNode }) => <button {...props}>{children}</button>,
    };
});
vi.mock("@moix197/dashboard", () => ({ useDashboardData: () => undefined }));
vi.mock("../components/LazyFormModal", () => ({ default: () => null }));

import InputDate from "../components/InputDate";
import InputMultiSelectSearchable from "../components/InputMultiSelectSearchable";
import InputSelect from "../components/InputSelect";
import InputSelectSearchable from "../components/InputSelectSearchable";
import InputText from "../components/InputText";
import InputTextArea from "../components/InputTextArea";
import { SimpleToggle } from "../components/SimpleToggle";

const setValue = () => undefined;
const options = [{ value: "a", name: "First" }];

afterEach(cleanup);

describe("field labels", () => {
    // Regression: the label stood next to the field without naming it, so a screen reader read the example text or nothing.
    it("name their field", () => {
        render(
            <>
                <InputText name="email" label="Email" value="" setValue={setValue} placeholder="you@example.com" />
                <InputTextArea name="notes" label="Notes" value="" setValue={setValue} />
                <InputSelect name="role" label="Role" value={undefined} setValue={setValue} options={options} />
                <InputSelectSearchable name="customer" label="Customer" value={undefined} setValue={setValue} options={options} />
            </>,
        );
        expect(screen.getByRole("textbox", { name: "Email" })).toBeTruthy();
        expect(screen.getByRole("textbox", { name: "Notes" })).toBeTruthy();
        expect(screen.getByRole("combobox", { name: "Role" })).toBeTruthy();
        expect(screen.getByRole("combobox", { name: "Customer" })).toBeTruthy();
    });

    it("name a date together with the chosen day, and its time", () => {
        render(<InputDate name="at" label="Date" value={new Date(2027, 0, 5, 9, 30)} setValue={setValue} includeTime />);
        // Testing Library leaves out a button that is part of its own name; browsers read both parts.
        const parts = screen.getByRole("button", { name: /^Date/ }).getAttribute("aria-labelledby")?.split(" ") ?? [];
        expect(parts.map((id) => document.getElementById(id)?.textContent)).toEqual(["Date", "January 5th, 2027"]);
        expect(screen.getByLabelText("Date", { selector: "input" })).toHaveProperty("value", "09:30");
    });

    it("name only their own field when two forms have the same one", () => {
        render(
            <>
                <InputText name="title" label="Title" value="one" setValue={setValue} />
                <InputText name="title" label="Title" value="two" setValue={setValue} />
            </>,
        );
        expect(screen.getAllByRole("textbox", { name: "Title" })).toHaveLength(2);
    });

    // Regression: a screen reader read "switch" and "button", without what they switch or remove.
    it("name a switch and the button that removes a chosen option", () => {
        render(
            <>
                <SimpleToggle value label={["Open", "Closed"]} />
                <InputMultiSelectSearchable name="roles" label="Roles" value={["a"]} setValue={setValue} options={options} keyToUseAsValue="value" />
            </>,
        );
        expect(screen.getByRole("switch", { name: "Open" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "Remove First" })).toBeTruthy();
    });
});
