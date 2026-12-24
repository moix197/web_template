// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { InputHTMLAttributes, ReactNode } from "react";

const showNotification = vi.hoisted(() => vi.fn());

// The base-ui barrel pulls host-app modules; plain elements are enough here.
vi.mock("@moix197/base-ui", async () => ({
    Label: ({ children }: { children: ReactNode }) => <span>{children}</span>,
    TitleXl: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
    SolidButton: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
        <button onClick={onClick}>{children}</button>
    ),
    LoadingCont: () => null,
    SaveStatusIndicator: () => null,
    Input: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
    useAutoSave: (await import("@moix197/base-ui/src/hooks/useAutoSave")).useAutoSave,
}));
vi.mock("@moix197/notifications", () => ({ useNotificationActions: () => ({ showNotification }) }));
vi.mock("../components/InputSelectSearchable", () => ({ default: () => null }));

import { LocaleProvider } from "@moix197/i18n";
import { BasicForm } from "../components/BasicForm";
import type { ResolvedFieldDef } from "../types";

const FIELDS: ResolvedFieldDef[] = [
    { name: "title", label: "Title", type: "text", validation: "textAllowEmptyString" },
    { name: "client", label: "Customer", type: "searchableSelect", validation: "text", options: "contacts" },
];

async function submitForm(fields: ResolvedFieldDef[], locale: "en" | "es" = "en") {
    const cb = vi.fn(async () => ({ err: false }));
    render(
        <LocaleProvider initialLocale={locale}>
            <BasicForm formValues={fields} operationType="create" btnText="Create" cb={cb} />
        </LocaleProvider>,
    );
    await act(async () => void fireEvent.click(screen.getByText("Create")));
    return cb;
}

beforeEach(() => showNotification.mockClear());
afterEach(cleanup);

describe("BasicForm with a needed field left empty", () => {
    // Regression: a project without a customer was sent, and the server answered "An error occurred".
    it.each([
        ["en", "Customer is required", "Validation Error"],
        ["es", "El campo Customer es obligatorio", "Error de validación"],
    ] as const)("names the field (%s) and does not submit", async (locale, message, title) => {
        const cb = await submitForm(FIELDS, locale);
        expect(cb).not.toHaveBeenCalled();
        expect(showNotification).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ err: true, title, message: `- ${message}\n` }),
        );
    });

    it("still explains what is wrong with a value that is not empty", async () => {
        await submitForm([{ name: "email", label: "Email", type: "text", validation: "email", defaultValue: "nope" }]);
        const { message } = showNotification.mock.calls[0]![0];
        expect(message).toMatch(/^- email /);
        expect(message).not.toContain("required");
    });

    it("submits once nothing is missing", async () => {
        const cb = await submitForm([FIELDS[0]!, { ...FIELDS[1]!, defaultValue: "c1" } as ResolvedFieldDef]);
        expect(cb).toHaveBeenCalledWith({ title: "", client: "c1" });
        expect(showNotification).not.toHaveBeenCalled();
    });
});
