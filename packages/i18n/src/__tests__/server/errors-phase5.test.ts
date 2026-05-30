/**
 * Phase 5 — new errors.* namespace key tests (Category B/C sites)
 *
 * For each of the 25 new `errors.*` keys added in Phase 5:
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
// Non-interpolated error keys from Phase 5
// ---------------------------------------------------------------------------

const PHASE_5_PLAIN_KEYS = [
    "errors.fileIdRequired",
    "errors.fileNotFound",
    "errors.fileTenantMismatch",
    "errors.fileDeleteNotOwner",
    "errors.folderNotEmpty",
    "errors.pdfUpdatePermissionDenied",
    "errors.pdfExtractionNotConfigured",
    "errors.pdfFieldNotConfigured",
    "errors.pdfInvalidMimeType",
    "errors.pdfDownloadFailed",
    "errors.subscriptionNotFound",
    "errors.importRecordsRequired",
    "errors.pwaBridgeSessionExpired",
    "errors.bulkRequestsMustBeArray",
    "errors.bulkRequestsRequired",
    "errors.activeTenantIdRequired",
    "errors.forbidden",
] as const;

// All interpolation args to avoid raw-placeholder returns
const ALL_ARGS = {
    category: "weddings",
    fieldName: "contractFile",
    status: "active",
    key: "wedding_videography",
    max: 20,
    hours: 36,
};

describe("Phase 5 errors — EN strings match uiStrings", () => {
    it("errors.fileIdRequired EN", () => {
        expect(serverT("errors.fileIdRequired", {}, "en")).toBe(uiStrings.errors.fileIdRequired.en);
    });
    it("errors.fileNotFound EN", () => {
        expect(serverT("errors.fileNotFound", {}, "en")).toBe(uiStrings.errors.fileNotFound.en);
    });
    it("errors.fileTenantMismatch EN", () => {
        expect(serverT("errors.fileTenantMismatch", {}, "en")).toBe(uiStrings.errors.fileTenantMismatch.en);
    });
    it("errors.fileDeleteNotOwner EN", () => {
        expect(serverT("errors.fileDeleteNotOwner", {}, "en")).toBe(uiStrings.errors.fileDeleteNotOwner.en);
    });
    it("errors.folderNotEmpty EN", () => {
        expect(serverT("errors.folderNotEmpty", {}, "en")).toBe(uiStrings.errors.folderNotEmpty.en);
    });
    it("errors.pdfUpdatePermissionDenied EN", () => {
        expect(serverT("errors.pdfUpdatePermissionDenied", {}, "en")).toBe(uiStrings.errors.pdfUpdatePermissionDenied.en);
    });
    it("errors.pdfExtractionNotConfigured EN", () => {
        expect(serverT("errors.pdfExtractionNotConfigured", {}, "en")).toBe(uiStrings.errors.pdfExtractionNotConfigured.en);
    });
    it("errors.pdfFieldNotConfigured EN", () => {
        expect(serverT("errors.pdfFieldNotConfigured", {}, "en")).toBe(uiStrings.errors.pdfFieldNotConfigured.en);
    });
    it("errors.pdfInvalidMimeType EN", () => {
        expect(serverT("errors.pdfInvalidMimeType", {}, "en")).toBe(uiStrings.errors.pdfInvalidMimeType.en);
    });
    it("errors.pdfDownloadFailed EN", () => {
        expect(serverT("errors.pdfDownloadFailed", {}, "en")).toBe(uiStrings.errors.pdfDownloadFailed.en);
    });
    it("errors.subscriptionNotFound EN", () => {
        expect(serverT("errors.subscriptionNotFound", {}, "en")).toBe(uiStrings.errors.subscriptionNotFound.en);
    });
    it("errors.importRecordsRequired EN", () => {
        expect(serverT("errors.importRecordsRequired", {}, "en")).toBe(uiStrings.errors.importRecordsRequired.en);
    });
    it("errors.pwaBridgeSessionExpired EN", () => {
        expect(serverT("errors.pwaBridgeSessionExpired", {}, "en")).toBe(uiStrings.errors.pwaBridgeSessionExpired.en);
    });
    it("errors.bulkRequestsMustBeArray EN", () => {
        expect(serverT("errors.bulkRequestsMustBeArray", {}, "en")).toBe(uiStrings.errors.bulkRequestsMustBeArray.en);
    });
    it("errors.bulkRequestsRequired EN", () => {
        expect(serverT("errors.bulkRequestsRequired", {}, "en")).toBe(uiStrings.errors.bulkRequestsRequired.en);
    });
    it("errors.activeTenantIdRequired EN", () => {
        expect(serverT("errors.activeTenantIdRequired", {}, "en")).toBe(uiStrings.errors.activeTenantIdRequired.en);
    });
    it("errors.forbidden EN", () => {
        expect(serverT("errors.forbidden", {}, "en")).toBe(uiStrings.errors.forbidden.en);
    });
});

describe("Phase 5 errors — ES strings (non-empty, not the key)", () => {
    for (const key of PHASE_5_PLAIN_KEYS) {
        it(`${key} ES is a non-empty string, not the key`, () => {
            const result = serverT(key, ALL_ARGS, "es");
            expect(result).toBeTruthy();
            expect(result).not.toBe(key);
            const subKey = key.split(".")[1] as keyof typeof uiStrings.errors;
            const nsObj = uiStrings.errors as Record<string, { en: string; es: string }>;
            expect(result).toBe(nsObj[subKey].es);
        });
    }
});

// ---------------------------------------------------------------------------
// Interpolated keys from Phase 5
// ---------------------------------------------------------------------------

describe("Phase 5 interpolated error keys — tokens are substituted", () => {
    it("errors.pdfConfigNotFound EN interpolates {{category}}", () => {
        const result = serverT("errors.pdfConfigNotFound", { category: "weddings" }, "en");
        expect(result).toContain("weddings");
        expect(result).not.toContain("{{category}}");
    });

    it("errors.pdfConfigNotFound ES interpolates {{category}}", () => {
        const result = serverT("errors.pdfConfigNotFound", { category: "weddings" }, "es");
        expect(result).toContain("weddings");
        expect(result).not.toContain("{{category}}");
    });

    it("errors.pdfFileNotFound EN interpolates {{fieldName}}", () => {
        const result = serverT("errors.pdfFileNotFound", { fieldName: "contractFile" }, "en");
        expect(result).toContain("contractFile");
        expect(result).not.toContain("{{fieldName}}");
    });

    it("errors.pdfFileNotFound ES interpolates {{fieldName}}", () => {
        const result = serverT("errors.pdfFileNotFound", { fieldName: "contractFile" }, "es");
        expect(result).toContain("contractFile");
        expect(result).not.toContain("{{fieldName}}");
    });

    it("errors.subscriptionCannotCancelStatus EN interpolates {{status}}", () => {
        const result = serverT("errors.subscriptionCannotCancelStatus", { status: "active" }, "en");
        expect(result).toContain("active");
        expect(result).not.toContain("{{status}}");
    });

    it("errors.subscriptionCannotCancelStatus ES interpolates {{status}}", () => {
        const result = serverT("errors.subscriptionCannotCancelStatus", { status: "active" }, "es");
        expect(result).toContain("active");
        expect(result).not.toContain("{{status}}");
    });

    it("errors.subscriptionCancelWindowExpired EN interpolates {{hours}}", () => {
        const result = serverT("errors.subscriptionCancelWindowExpired", { hours: 36 }, "en");
        expect(result).toContain("36");
        expect(result).not.toContain("{{hours}}");
    });

    it("errors.subscriptionCancelWindowExpired ES interpolates {{hours}}", () => {
        const result = serverT("errors.subscriptionCancelWindowExpired", { hours: 36 }, "es");
        expect(result).toContain("36");
        expect(result).not.toContain("{{hours}}");
    });

    it("errors.importConfigNotFound EN interpolates {{key}}", () => {
        const result = serverT("errors.importConfigNotFound", { key: "wedding_videography" }, "en");
        expect(result).toContain("wedding_videography");
        expect(result).not.toContain("{{key}}");
    });

    it("errors.importConfigNotFound ES interpolates {{key}}", () => {
        const result = serverT("errors.importConfigNotFound", { key: "wedding_videography" }, "es");
        expect(result).toContain("wedding_videography");
        expect(result).not.toContain("{{key}}");
    });

    it("errors.bulkRequestsTooMany EN interpolates {{max}}", () => {
        const result = serverT("errors.bulkRequestsTooMany", { max: 20 }, "en");
        expect(result).toContain("20");
        expect(result).not.toContain("{{max}}");
    });

    it("errors.bulkRequestsTooMany ES interpolates {{max}}", () => {
        const result = serverT("errors.bulkRequestsTooMany", { max: 20 }, "es");
        expect(result).toContain("20");
        expect(result).not.toContain("{{max}}");
    });

    it("errors.modelNotFoundForCategory EN interpolates {{category}}", () => {
        const result = serverT("errors.modelNotFoundForCategory", { category: "services" }, "en");
        expect(result).toContain("services");
        expect(result).not.toContain("{{category}}");
    });

    it("errors.modelNotFoundForCategory ES interpolates {{category}}", () => {
        const result = serverT("errors.modelNotFoundForCategory", { category: "services" }, "es");
        expect(result).toContain("services");
        expect(result).not.toContain("{{category}}");
    });

    it("errors.bulkCreateNotEnabled EN interpolates {{category}}", () => {
        const result = serverT("errors.bulkCreateNotEnabled", { category: "orders" }, "en");
        expect(result).toContain("orders");
        expect(result).not.toContain("{{category}}");
    });

    it("errors.bulkCreateNotEnabled ES interpolates {{category}}", () => {
        const result = serverT("errors.bulkCreateNotEnabled", { category: "orders" }, "es");
        expect(result).toContain("orders");
        expect(result).not.toContain("{{category}}");
    });
});

// ---------------------------------------------------------------------------
// No undefined values in uiStrings for all Phase 5 error keys
// ---------------------------------------------------------------------------

describe("Phase 5 errors — no undefined values in uiStrings", () => {
    const ALL_PHASE_5_KEYS = [
        ...PHASE_5_PLAIN_KEYS,
        "errors.pdfConfigNotFound",
        "errors.pdfFileNotFound",
        "errors.subscriptionCannotCancelStatus",
        "errors.subscriptionCancelWindowExpired",
        "errors.importConfigNotFound",
        "errors.bulkRequestsTooMany",
        "errors.modelNotFoundForCategory",
        "errors.bulkCreateNotEnabled",
    ] as const;

    for (const key of ALL_PHASE_5_KEYS) {
        it(`${key} has defined EN and ES leaves in uiStrings`, () => {
            const en = serverT(key, ALL_ARGS, "en");
            const es = serverT(key, ALL_ARGS, "es");
            expect(en).toBeDefined();
            expect(en).not.toBe(key);
            expect(es).toBeDefined();
            expect(es).not.toBe(key);
        });
    }
});
