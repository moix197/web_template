// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import React from "react";

// poc-workspaces C02: the system owner gets the operator form (hidden
// industries suffixed, posts to /api/admin/workspaces); everyone else, and
// the owner on any error, gets today's public form. Authorization stays
// server-side: this only picks the form.

type FormProps = {
    formValues: ReadonlyArray<{
        name: string;
        defaultValue?: string;
        options?: ReadonlyArray<{ value: string; name: string | { en: string } }>;
    }>;
    cb: (item: Record<string, unknown>) => Promise<unknown>;
};
const form = vi.hoisted(() => ({ last: null as FormProps | null }));
const session = vi.hoisted(() => ({ role: "user" as string | undefined }));
const api = vi.hoisted(() => ({ getCall: vi.fn(), postCall: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("@moix197/forms", () => ({
    BasicForm: (props: FormProps) => {
        form.last = props;
        return null;
    },
    requireCreateFields: <T,>(values: T) => values,
}));
vi.mock("@moix197/base-ui", () => api);
vi.mock("@moix197/auth", () => ({
    useUserSessionData: () => ({ session: { user: { id: "u1", role: session.role } } }),
}));
vi.mock("@moix197/dashboard", async () => {
    const { createContext } = await import("react");
    const { toAutoSaveResult } = await import("@moix197/dashboard/src/utils/apiResponse");
    return { DashboardDataContext: createContext<unknown>(null), toAutoSaveResult };
});
vi.mock("@moix197/notifications", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/notifications")>()),
    useNotificationActions: () => ({ showNotification: vi.fn() }),
}));
vi.mock("@moix197/workspaces", () => ({
    useTenantData: () => ({ activeTenant: { _id: "t1" } }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@moix197/i18n", () => ({
    useLocale: () => ({ locale: "en" }),
    interpolate: (text: string) => text,
    translateString: (value: string | Record<string, string>, locale: string) =>
        typeof value === "string" ? value : value[locale],
    SUPPORTED_LOCALES: ["en", "es"],
    uiStrings: {
        common: { newPrefix: { en: "New {{singularName}}" } },
        workspace: { hiddenIndustrySuffix: { en: "(hidden)", es: "(oculta)" } },
    },
}));

import { DashboardDataContext } from "@moix197/dashboard";
import NewTenantPage from "@/app/dashboard/workspaces/new/page";

const PUBLIC_OPTIONS = [
    { value: "workshop", name: { en: "Workshop", es: "Taller" } },
    { value: "kiosk", name: { en: "Kiosk", es: "Quiosco" } },
];
const OPERATOR_OPTIONS = [
    { ...PUBLIC_OPTIONS[0], visibility: "public" },
    { ...PUBLIC_OPTIONS[1], visibility: "public" },
    { value: "pocA", name: { en: "pocA", es: "pocA" }, visibility: "internal" },
];

const config = {
    tenants: {
        data: { singularName: "workspace" },
        forms: {
            create: {
                values: [
                    { name: "name", type: "text", validation: "text" },
                    { name: "industry", type: "select", validation: "text", options: PUBLIC_OPTIONS },
                ],
            },
        },
    },
};

const getAllItems = vi.fn(async () => undefined);

function renderPage() {
    return render(
        <DashboardDataContext.Provider value={{ config, getAllItems } as never}>
            <NewTenantPage />
        </DashboardDataContext.Provider>,
    );
}

const industryField = () => form.last?.formValues.find((field) => field.name === "industry");
const industryLabels = () =>
    industryField()?.options?.map((option) => (typeof option.name === "string" ? option.name : option.name.en));

/** Answers per endpoint; anything unlisted is an error. */
function serveIndustries(answers: Record<string, unknown>) {
    api.getCall.mockImplementation(async (url: string) => answers[url] ?? { err: true, message: "nope" });
}

const PUBLIC_ANSWER = { err: false, industries: PUBLIC_OPTIONS };

beforeEach(() => {
    vi.clearAllMocks();
    form.last = null;
    session.role = "user";
    api.postCall.mockResolvedValue({ err: false, value: { slug: "acme" } });
    serveIndustries({ "/api/workspaceIndustries": PUBLIC_ANSWER });
});

async function submit(item: Record<string, unknown>) {
    await act(async () => {
        await form.last?.cb(item);
    });
}

describe("new workspace page", () => {
    it("a non-owner never calls /api/admin/workspaces and posts to /api/create", async () => {
        renderPage();
        await waitFor(() => expect(form.last).not.toBeNull());
        await submit({ name: "Acme", industry: "workshop" });

        expect(api.getCall).not.toHaveBeenCalledWith("/api/admin/workspaces");
        expect(industryLabels()).toEqual(["Workshop", "Kiosk"]);
        expect(api.postCall).toHaveBeenCalledWith("/api/create", expect.objectContaining({ category: "tenants" }));
        expect(router.push).toHaveBeenCalledWith("/dashboard/acme");
    });

    it("lists the server's ENABLED_INDUSTRIES subset, not the client config, and preselects its first entry", async () => {
        serveIndustries({ "/api/workspaceIndustries": { err: false, industries: [PUBLIC_OPTIONS[1]] } });
        renderPage();
        await waitFor(() => expect(form.last).not.toBeNull());

        expect(industryLabels()).toEqual(["Kiosk"]);
        expect(industryField()?.defaultValue).toBe("kiosk");
    });

    it("renders no form until the industry options are known", async () => {
        api.getCall.mockImplementation(() => new Promise(() => undefined));
        renderPage();
        await waitFor(() => expect(api.getCall).toHaveBeenCalledWith("/api/workspaceIndustries"));

        expect(form.last).toBeNull();
    });

    it("the system owner sees hidden industries suffixed and submits to /api/admin/workspaces", async () => {
        session.role = "owner";
        serveIndustries({ "/api/admin/workspaces": { err: false, industries: OPERATOR_OPTIONS } });
        renderPage();
        await waitFor(() => expect(industryLabels()).toEqual(["Workshop", "Kiosk", "pocA (hidden)"]));
        await submit({ name: "Acme", industry: "pocA" });

        expect(api.getCall).not.toHaveBeenCalledWith("/api/workspaceIndustries");
        expect(api.postCall).toHaveBeenCalledWith("/api/admin/workspaces", { data: { name: "Acme", industry: "pocA" } });
        expect(router.push).toHaveBeenCalledWith("/dashboard/acme");
    });

    it("never mutates the shared config's industry options", async () => {
        session.role = "owner";
        serveIndustries({ "/api/admin/workspaces": { err: false, industries: OPERATOR_OPTIONS } });
        renderPage();
        await waitFor(() => expect(industryLabels()).toHaveLength(3));

        expect(config.tenants.forms.create.values[1]!.options).toBe(PUBLIC_OPTIONS);
        expect(PUBLIC_OPTIONS).toHaveLength(2);
    });

    it.each([
        ["a 403 error", { err: true, message: "You don't have the required system permissions." }],
        ["a malformed answer", { err: false }],
    ])("the owner falls back to the public list on %s", async (_label, answer) => {
        session.role = "owner";
        serveIndustries({ "/api/admin/workspaces": answer, "/api/workspaceIndustries": PUBLIC_ANSWER });
        renderPage();
        await waitFor(() => expect(form.last).not.toBeNull());
        await submit({ name: "Acme", industry: "workshop" });

        expect(industryLabels()).toEqual(["Workshop", "Kiosk"]);
        expect(api.postCall).toHaveBeenCalledWith("/api/create", expect.objectContaining({ category: "tenants" }));
    });

    it("keeps the config's own select when both lists fail (as before)", async () => {
        serveIndustries({});
        renderPage();
        await waitFor(() => expect(form.last).not.toBeNull());

        expect(industryField()?.options).toBe(PUBLIC_OPTIONS);
        await submit({ name: "Acme", industry: "workshop" });
        expect(api.postCall).toHaveBeenCalledWith("/api/create", expect.objectContaining({ category: "tenants" }));
    });
});
