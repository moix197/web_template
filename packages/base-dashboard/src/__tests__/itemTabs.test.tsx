/** The tabs of an item's page: each is one link, and the lists in them have readable names and working addresses. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { makeDashboardConfig } from "./testConfigs";
import type { DashboardRelatedSection } from "../types/sections.types";

const lists = vi.hoisted(() => [] as { category: string; sectionTitle?: string; itemUrl?: string }[]);

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }), usePathname: () => "/" }));
vi.mock("@moix197/base-ui", () => import("@moix197/base-ui/src/components/ui/tabs-compat"));
vi.mock("@moix197/dashboard", () => ({ ArrayList: () => null, prefetchItemBundle: vi.fn() }));
vi.mock("../components/tabs/GeneralTab", () => ({ GeneralTab: () => null }));
vi.mock("../components/lists/RelatedItemWithList", () => ({
    RelatedItemWithList: (props: (typeof lists)[number]) => {
        lists.push(props);
        return null;
    },
}));
vi.mock("../providers/DashboardDataContextProvider", () => ({ DashboardDataContext: React.createContext({}) }));

import { MainWithTabs } from "../components/tabs/MainWithTabs";

const perm = { contacts: { read: true, create: false, update: false, delete: false } };
const config = {
    contacts: makeDashboardConfig("contacts"),
    userTenants: makeDashboardConfig("userTenants", { data: { name: "userTenants", singularName: "Member", pluralName: "Members" }, perm }),
    invoices: makeDashboardConfig("invoices", { data: { name: "invoices", singularName: "Invoice", pluralName: "Invoices" }, perm }),
};

function renderTabs(section: DashboardRelatedSection, position: "regular" | "showAtMain" | "showAtMainTop" = "regular") {
    render(
        <MainWithTabs
            existingValues={{ _id: "c1", seqId: 7 }}
            category="contacts"
            parentCategory=""
            config={config}
            updateCb={vi.fn()}
            activeTenant={{ _id: "t1", slug: "acme" }}
            activeTenantId="t1"
            tenantSlug="acme"
            itemId="c1"
            relatedItemsAry={{ showAtMainTop: [], showAtMain: [], regular: [], [position]: [section] }}
            activeTab={position === "regular" ? section.name : "general"}
        />,
    );
    return lists.at(-1)!;
}

beforeEach(() => {
    cleanup();
    lists.length = 0;
});

describe("the tabs of an item's page", () => {
    it("are links themselves, not links inside buttons", () => {
        renderTabs({ name: "invoices" });
        const tabs = screen.getAllByRole("tab");
        expect(tabs.map((tab) => [tab.textContent, tab.tagName, tab.getAttribute("href")])).toEqual([
            ["General", "A", "/dashboard/acme/contacts/7"],
            ["Invoices", "A", "/dashboard/acme/contacts/7/invoices"],
        ]);
        expect(tabs.flatMap((tab) => [...tab.querySelectorAll("a, button")])).toEqual([]);
        expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true"]);
    });

    it("give the rows of their list an address with single slashes", () => {
        expect(renderTabs({ name: "invoices" }).itemUrl).toBe("/dashboard/acme/invoices/");
    });
});

describe.each(["regular", "showAtMain", "showAtMainTop"] as const)("the heading of a list (%s)", (position) => {
    it.each([
        ["its own title first", { name: "userTenants", sectionTitle: "Our people", label: "Staff" }, "Our people"],
        ["then its label", { name: "userTenants", label: "Staff" }, "Staff"],
        ["then the category's name, never the raw key", { name: "userTenants" }, "Members"],
    ])("is %s", (_what, section, title) => {
        expect(renderTabs(section, position).sectionTitle).toBe(title);
    });
});
