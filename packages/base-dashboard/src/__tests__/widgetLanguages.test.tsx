/** The texts of the home boxes, in both languages or as plain text. */
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const updatePreference = vi.hoisted(() => vi.fn());
const rows = vi.hoisted(() => ({ value: [] as object[] }));

vi.mock("@moix197/base-ui", () => ({
    SectionBorder: ({ title, sectionId, onPersistState, children }: { title: string; sectionId: string; onPersistState: (id: string, open: boolean) => void; children: ReactNode }) => (
        <section>
            <h2 onClick={() => onPersistState(sectionId, false)}>{title}</h2>
            {children}
        </section>
    ),
    TableHover: ({ valuesToUse }: { valuesToUse: { label?: string }[] }) => <p>{valuesToUse.map(({ label }) => label).join("|")}</p>,
    Skeleton: () => null,
    toDateValue: (value: string) => new Date(value),
    toRenderableNode: (value: unknown) => value,
}));
vi.mock("@moix197/next-ui", () => ({ Link: ({ children }: { children: ReactNode }) => <a>{children}</a> }));
vi.mock("../hooks/useWidgetData", () => ({
    useWidgetData: () => (rows.value.length > 0 ? { status: "loaded", data: rows.value, refreshFailed: false } : { status: "empty", refreshFailed: false }),
}));
vi.mock("../hooks/useTenantTimezone", () => ({ useTenantTimezone: () => "UTC" }));
vi.mock("../hooks/useUserPreferences", () => ({ useUserPreferences: () => ({ preferences: null, updatePreference }) }));

import { LocaleProvider } from "@moix197/i18n";
import { DashboardWidgets, type DashboardWidgetDef } from "../components/DashboardWidgets";

const both = (en: string, es: string) => ({ en, es });
const widgets: DashboardWidgetDef[] = [
    { type: "stats", props: { title: both("Active orders", "Pedidos activos"), category: "orders", statType: "count" } },
    { type: "upcoming", props: { title: both("Next visits", "Próximas visitas"), category: "visits", dateField: "at", displayFields: [{ key: "at", label: both("Date", "Fecha"), type: "date" }] } },
    { type: "recent", props: { title: "Plain title", category: "orders", displayFields: [{ key: "title", label: both("Title", "Título") }, { key: "status", label: "Plain label" }] } },
];

function show(locale: "en" | "es") {
    return render(
        <LocaleProvider initialLocale={locale}>
            <DashboardWidgets widgets={widgets} tenantSlug="acme" />
        </LocaleProvider>,
    );
}
const titles = () => screen.getAllByRole("heading").map((heading) => heading.textContent);

beforeEach(() => {
    cleanup();
    updatePreference.mockClear();
    rows.value = [{ _id: "1", title: "A", at: "2999-01-01" }];
});

describe("home boxes", () => {
    it.each([
        ["en" as const, ["Active orders", "Next visits", "Plain title"], "Date", "Title|Plain label", "Total items"],
        ["es" as const, ["Pedidos activos", "Próximas visitas", "Plain title"], "Fecha", "Título|Plain label", "Elementos en total"],
    ])("show titles, columns and the total in the person's language (%s)", (locale, expected, column, labels, total) => {
        show(locale);
        expect(titles()).toEqual(expected);
        expect(screen.getByText(column)).toBeTruthy();
        expect(screen.getByText(new RegExp(`^${labels.replace("|", "\\|")}`))).toBeTruthy();
        expect(screen.getByText(total)).toBeTruthy();
    });

    it("say in the person's language that they are empty", () => {
        rows.value = [];
        show("es");
        expect(screen.getByText("No hay próximos elementos")).toBeTruthy();
        expect(screen.getByText("No se encontraron elementos")).toBeTruthy();
    });

    // The folded state is stored by box: it must survive a change of language, and a title that gets a translation.
    it("keep the same folded state in every language", () => {
        for (const locale of ["en", "es"] as const) {
            const { unmount } = show(locale);
            fireEvent.click(screen.getAllByRole("heading")[0]!);
            unmount();
        }
        const [[first], [second]] = updatePreference.mock.calls as [[object], [object]];
        expect(first).toEqual(second);
        expect(JSON.stringify(first)).toContain("active-orders");
    });
});
