// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const { modalModuleLoaded, showNotification } = vi.hoisted(() => ({
    modalModuleLoaded: vi.fn(),
    showNotification: vi.fn(),
}));

vi.mock("@moix197/base-ui", () => ({
    Combobox: ({ footer }: { footer?: ReactNode }) => <div>{footer}</div>,
    SolidButton: ({ children, onClick }: { children: ReactNode; onClick: (e: unknown) => void }) => (
        <button onClick={onClick}>{children}</button>
    ),
    LoadingCont: () => null,
    SaveStatusIndicator: () => null,
    useAutoSave: () => ({ saveState: { status: "idle" }, triggerSave: vi.fn(), markModified: vi.fn() }),
}));
vi.mock("@moix197/dashboard", () => ({ useDashboardData: vi.fn() }));
vi.mock("@moix197/notifications", () => ({ useNotificationActions: () => ({ showNotification }) }));
vi.mock("../components/FormModal", () => {
    modalModuleLoaded();
    return {
        default: ({ show, category }: { show?: boolean; category?: string }) =>
            show ? <div role="dialog">{category}</div> : null,
    };
});

import InputSelectSearchable from "../components/InputSelectSearchable";
import type { FormsConfigMap } from "../types";

const grants = (create: boolean) => ({ contacts: { create, read: true, update: false, delete: false } });
const contacts = { data: { singularName: "Contact" } };

function renderSelect(allowAddNew: boolean, config: FormsConfigMap = { contacts: { ...contacts, perm: grants(true) } }) {
    render(
        <InputSelectSearchable
            name="contactId"
            value=""
            setValue={vi.fn()}
            options="contacts"
            config={config}
            allowAddNew={allowAddNew}
        />,
    );
}

afterEach(cleanup);

describe("InputSelectSearchable create popup", () => {
    it("does not load the popup when adding is not offered", async () => {
        renderSelect(false);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(modalModuleLoaded).not.toHaveBeenCalled();
        expect(screen.queryByText(/create new/i)).toBeNull();
    });

    it.each([
        ["may only read the category", { contacts: { ...contacts, perm: grants(false) } }],
        ["has no right on the category", { contacts }],
    ])("does not offer adding to someone who %s", async (_who, config) => {
        renderSelect(true, config);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(modalModuleLoaded).not.toHaveBeenCalled();
        expect(screen.queryByText(/create new/i)).toBeNull();
    });

    it("keeps the form when the popup can't be downloaded, and opens it on the next try", async () => {
        // Fails on mount (silently) and on the first click (with a message)
        modalModuleLoaded.mockImplementationOnce(() => {
            throw new Error("chunk failed");
        });
        modalModuleLoaded.mockImplementationOnce(() => {
            throw new Error("chunk failed");
        });
        renderSelect(true);
        await waitFor(() => expect(modalModuleLoaded).toHaveBeenCalledTimes(1));
        expect(showNotification).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText(/create new contact/i));
        await waitFor(() => expect(showNotification).toHaveBeenCalledWith(expect.objectContaining({ err: true })));
        expect(screen.queryByRole("dialog")).toBeNull();
        fireEvent.click(screen.getByText(/create new contact/i));
        await waitFor(() => expect(screen.getByRole("dialog").textContent).toBe("contacts"));
    });

    it("opens the popup for the category when adding is offered", async () => {
        renderSelect(true);
        expect(screen.queryByRole("dialog")).toBeNull();
        fireEvent.click(screen.getByText(/create new contact/i));
        await waitFor(() => expect(screen.getByRole("dialog").textContent).toBe("contacts"));
    });
});
