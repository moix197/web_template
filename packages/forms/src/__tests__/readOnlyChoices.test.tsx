// @vitest-environment jsdom
/** A choice somebody may only read arrives as a text field (`filterCategoryConfig`): it shows what was chosen, never the stored id. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { useEffect, type InputHTMLAttributes, type ReactNode } from "react";

const lists = vi.hoisted(() => ({ rows: {} as Record<string, object[]>, asked: [] as string[] }));

vi.mock("@moix197/base-ui", async () => ({
    Label: ({ children, ...props }: { children: ReactNode }) => <label {...props}>{children}</label>,
    TitleXl: () => null,
    SolidButton: () => null,
    LoadingCont: () => null,
    SaveStatusIndicator: () => null,
    Input: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
    useAutoSave: (await import("@moix197/base-ui/src/hooks/useAutoSave")).useAutoSave,
}));
vi.mock("@moix197/dashboard", () => ({
    useDashboardData: (category: string, setRows: (rows: object[]) => void) => {
        useEffect(() => {
            if (!category) return;
            lists.asked.push(category);
            setRows(lists.rows[category] ?? []);
        }, [category]);
    },
}));
vi.mock("@moix197/notifications", () => ({ useNotificationActions: () => ({ showNotification: vi.fn() }) }));

import { LocaleProvider } from "@moix197/i18n";
import { BasicForm } from "../components/BasicForm";
import type { FormsConfigMap, ResolvedFieldDef } from "../types";

const ID = "64b0000000000000000000aa";
/** As the server sends it: the type is replaced, the rest of the field stays. */
const asReadOnly = (field: object) => ({ ...field, type: "text", readOnly: true, disabled: true }) as unknown as ResolvedFieldDef;
const customer = asReadOnly({ name: "customer", label: "Customer", validation: "objectId", options: "contacts", keyToUseAsValue: "_id", keyToDisplay: "displayName" });
const status = asReadOnly({ name: "status", label: "Status", validation: "text", options: [{ value: "on_hold", name: "On hold" }] });
const configFor = (read: boolean) => ({ contacts: { perm: { contacts: { read } } } }) as unknown as FormsConfigMap;

function show(field: ResolvedFieldDef, record: Record<string, unknown>, { read = false, locale = "en" as "en" | "es" } = {}) {
    render(
        <LocaleProvider initialLocale={locale}>
            <BasicForm formValues={[field]} existingValues={record} operationType="update" config={configFor(read)} />
        </LocaleProvider>,
    );
    return screen.getByRole<HTMLInputElement>("textbox");
}

beforeEach(() => Object.assign(lists, { rows: { contacts: [{ _id: ID, displayName: "Ada" }] }, asked: [] }));
afterEach(cleanup);

describe("a choice somebody may only read", () => {
    it("shows the name kept with the record, and asks for no list", () => {
        const field = show(customer, { customer: ID, customerDisplay: { name: "Ada Lovelace" } });
        expect(field).toMatchObject({ value: "Ada Lovelace", disabled: true });
        expect(lists.asked).toEqual([]);
    });

    it("shows the name from the list to somebody who may read that list", () => {
        expect(show(customer, { customer: ID }, { read: true }).value).toBe("Ada");
    });

    it.each([["en", "Not visible to you"], ["es", "No visible para ti"]] as const)("says so (%s) when the name is not for this person, without a request", (locale, text) => {
        expect(show(customer, { customer: ID }, { locale }).value).toBe(text);
        expect(lists.asked).toEqual([]);
    });

    it("says the same when the chosen one is gone from the list", () => {
        lists.rows = {};
        expect(show(customer, { customer: ID }, { read: true }).value).toBe("Not visible to you");
    });

    it("stays empty when nothing was chosen", () => {
        expect(show(customer, { customer: null, title: "x" }).value).toBe("");
    });

    it("shows the text of a fixed choice", () => {
        expect(show(status, { status: "on_hold" }).value).toBe("On hold");
    });

    it("names every one of a multiple choice", () => {
        const roles = asReadOnly({ name: "roles", label: "Roles", validation: "array", options: [{ value: "customer", name: "Cliente" }, { value: "vendor", name: "Proveedor" }] });
        expect(show(roles, { roles: ["customer", "vendor"] }).value).toBe("Cliente, Proveedor");
    });

    it("never shows the ids of a multiple choice", () => {
        const people = { ...customer, name: "people" } as typeof customer;
        const other = "64b0000000000000000000bb";
        expect(show(people, { people: [ID, other] }).value).toBe("Not visible to you");
        cleanup();
        expect(show(people, { people: [ID, other] }, { read: true }).value).toBe("Ada, Not visible to you");
        cleanup();
        expect(show(people, { people: [], title: "x" }).value).toBe("");
    });

    it("keeps a value that is no id, such as a role", () => {
        expect(show(asReadOnly({ name: "role", label: "Role", validation: "text", options: "roles" }), { role: "owner" }).value).toBe("owner");
    });

    it("leaves an ordinary text field alone, also when it holds an id", () => {
        expect(show(asReadOnly({ name: "code", label: "Code", validation: "text" }), { code: ID }).value).toBe(ID);
    });
});
