// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocalStorage } from "@moix197/helpers";

// The barrel pulls host-app modules; the real builder is what matters here.
vi.mock("@moix197/dashboard", async () => ({
    ...(await import("@moix197/dashboard/src/hooks/buildUrlParamsFromStorage")),
}));

import { buildCategoryHref } from "@/components/dashboard/buildCategoryHref";

const PLAIN = "/dashboard/studio/projects";
const hrefFor = (canReadStorage = true) =>
    buildCategoryHref("studio", "projects", "t1", "ut1", canReadStorage);

afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
});

describe("buildCategoryHref", () => {
    // Regression: the filters were parsed twice, so they never reached the link.
    it("carries the saved text filters, sorting, view and date filter", () => {
        setLocalStorage("tenant_t1_category_filters_projects", { title: "Smith & Co", stage: "" });
        setLocalStorage("tenant_t1_category_sortField_projects", "title");
        setLocalStorage("tenant_t1_category_sortOrder_projects", "desc");
        setLocalStorage("tenant_t1_category_view_projects", "assigned");
        setLocalStorage("tenant_t1_category_dateFilter_projects", "upcoming");
        const [path, query] = hrefFor().split("?");
        expect(path).toBe(PLAIN);
        expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
            title: "Smith & Co",
            _sort: "title",
            _order: "desc",
            view: "assigned",
            dateFilter: "upcoming",
        });
    });

    it("does not use the filters of another workspace", () => {
        setLocalStorage("tenant_t2_category_filters_projects", { title: "Other" });
        expect(hrefFor()).toBe(PLAIN);
    });

    it("is the plain link before storage can be read", () => {
        setLocalStorage("tenant_t1_category_filters_projects", { title: "Smith" });
        expect(hrefFor(false)).toBe(PLAIN);
    });

    it("is the plain link when the browser blocks storage", () => {
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new Error("denied");
        });
        expect(hrefFor()).toBe(PLAIN);
    });
});
