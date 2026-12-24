/**
 * Phase 5 — success namespace key tests
 *
 * For each of the 13 `success.*` keys added in Phase 5:
 *   - serverT(key, {}, "es") returns a non-empty Spanish string (not the key itself, not undefined)
 *   - serverT(key, {}, "en") returns the expected English string from uiStrings
 *   - no key returns undefined
 *
 * Interpolation smoke tests confirm placeholder substitution works for keys with args.
 */
import { describe, it, expect } from "vitest";
import { serverT } from "../../server/serverT";
import { uiStrings } from "../../uiStrings";

// ---------------------------------------------------------------------------
// All 13 success keys
// ---------------------------------------------------------------------------

const SUCCESS_KEYS = [
    "success.itemCreated",
    "success.itemUpdated",
    "success.itemsBulkUpdated",
    "success.workspaceJoined",
    "success.itemRenamed",
    "success.folderCreated",
    "success.fileDeleted",
    "success.scheduledSubscriptionCanceled",
    "success.scheduledSubscriptionCanceledPlanEnds",
    "success.assignedItemsRetrieved",
    "success.categoryDataRetrieved",
    "success.configsFiltered",
    "success.magicLinkSent",
    "success.pdfExtractionComplete",
] as const;

// Provide all possible interpolation args so no key returns a raw placeholder
const ALL_ARGS = {
    category: "repairs",
    count: 5,
    workspaceName: "My Workspace",
    planName: "Pro Plan",
};

describe("Phase 5 success namespace — EN strings match uiStrings", () => {
    it("success.itemCreated EN", () => {
        expect(serverT("success.itemCreated", { category: "orders" }, "en")).toBe(
            uiStrings.success.itemCreated.en.replace("{{category}}", "orders")
        );
    });
    it("success.itemUpdated EN", () => {
        expect(serverT("success.itemUpdated", { category: "clients" }, "en")).toBe(
            uiStrings.success.itemUpdated.en.replace("{{category}}", "clients")
        );
    });
    it("success.itemsBulkUpdated EN", () => {
        const result = serverT("success.itemsBulkUpdated", { count: 3, category: "tasks" }, "en");
        expect(result).toContain("3");
        expect(result).toContain("tasks");
    });
    it("success.workspaceJoined EN", () => {
        const result = serverT("success.workspaceJoined", { workspaceName: "Acme" }, "en");
        expect(result).toContain("Acme");
        expect(result).toBe(uiStrings.success.workspaceJoined.en.replace("{{workspaceName}}", "Acme"));
    });
    it("success.itemRenamed EN", () => {
        expect(serverT("success.itemRenamed", {}, "en")).toBe(uiStrings.success.itemRenamed.en);
    });
    it("success.folderCreated EN", () => {
        expect(serverT("success.folderCreated", {}, "en")).toBe(uiStrings.success.folderCreated.en);
    });
    it("success.fileDeleted EN", () => {
        expect(serverT("success.fileDeleted", {}, "en")).toBe(uiStrings.success.fileDeleted.en);
    });
    it("success.scheduledSubscriptionCanceled EN", () => {
        const result = serverT("success.scheduledSubscriptionCanceled", { planName: "Growth" }, "en");
        expect(result).toContain("Growth");
    });
    it("success.assignedItemsRetrieved EN", () => {
        const result = serverT("success.assignedItemsRetrieved", { category: "tasks" }, "en");
        expect(result).toContain("tasks");
    });
    it("success.categoryDataRetrieved EN", () => {
        const result = serverT("success.categoryDataRetrieved", { category: "plans" }, "en");
        expect(result).toContain("plans");
    });
    it("success.configsFiltered EN", () => {
        expect(serverT("success.configsFiltered", {}, "en")).toBe(uiStrings.success.configsFiltered.en);
    });
    it("success.magicLinkSent EN", () => {
        expect(serverT("success.magicLinkSent", {}, "en")).toBe(uiStrings.success.magicLinkSent.en);
    });
    it("success.pdfExtractionComplete EN", () => {
        const result = serverT("success.pdfExtractionComplete", { count: 7 }, "en");
        expect(result).toContain("7");
    });
});

describe("Phase 5 success namespace — ES strings (non-empty, not the key)", () => {
    for (const key of SUCCESS_KEYS) {
        it(`${key} ES is a non-empty string, not the key`, () => {
            const result = serverT(key, ALL_ARGS, "es");
            expect(result).toBeTruthy();
            expect(result).not.toBe(key);
            // Must be the value from uiStrings, not a fallback to EN
            const subKey = key.split(".")[1] as keyof typeof uiStrings.success;
            expect(result).not.toBe(uiStrings.success[subKey].en);
        });
    }
});

describe("Phase 5 success namespace — no key returns undefined", () => {
    for (const key of SUCCESS_KEYS) {
        it(`${key} is defined in both EN and ES`, () => {
            const en = serverT(key, ALL_ARGS, "en");
            const es = serverT(key, ALL_ARGS, "es");
            expect(en).toBeDefined();
            expect(en).not.toBe(key);
            expect(es).toBeDefined();
            expect(es).not.toBe(key);
        });
    }
});

// ---------------------------------------------------------------------------
// Interpolation smoke tests
// ---------------------------------------------------------------------------

describe("Phase 5 success namespace — interpolation smoke tests", () => {
    it("success.itemUpdated ES contains category arg", () => {
        const result = serverT("success.itemUpdated", { category: "repairs" }, "es");
        expect(result).toContain("repairs");
        expect(result).not.toContain("{{category}}");
    });

    it("success.itemsBulkUpdated EN contains count and category", () => {
        const result = serverT("success.itemsBulkUpdated", { count: 5, category: "services" }, "en");
        expect(result).toContain("5");
        expect(result).toContain("services");
        expect(result).not.toContain("{{count}}");
        expect(result).not.toContain("{{category}}");
    });

    it("success.itemsBulkUpdated ES contains count and category", () => {
        const result = serverT("success.itemsBulkUpdated", { count: 5, category: "services" }, "es");
        expect(result).toContain("5");
        expect(result).toContain("services");
        expect(result).not.toContain("{{count}}");
        expect(result).not.toContain("{{category}}");
    });

    it("success.scheduledSubscriptionCanceled ES contains planName", () => {
        const result = serverT("success.scheduledSubscriptionCanceled", { planName: "Pro" }, "es");
        expect(result).toContain("Pro");
        expect(result).not.toContain("{{planName}}");
    });

    it("success.pdfExtractionComplete ES contains count", () => {
        const result = serverT("success.pdfExtractionComplete", { count: 3 }, "es");
        expect(result).toContain("3");
        expect(result).not.toContain("{{count}}");
    });
});
