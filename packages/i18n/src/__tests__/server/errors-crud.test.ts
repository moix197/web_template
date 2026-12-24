/**
 * Phase 3 — CRUD, admin, and verifyOtp errors namespace key tests
 *
 * For each new `errors.*` key added in Phase 3:
 *   - serverT(key, {}, "es") returns a non-empty Spanish string (not the key itself, not undefined)
 *   - serverT(key, {}, "en") returns the expected English string from uiStrings
 *
 * Keys that use interpolation are tested with placeholder args so the token
 * is substituted — both EN and ES strings must not be the raw key.
 */
import { describe, it, expect } from "vitest";
import { serverT } from "../../server/serverT";
import { uiStrings } from "../../uiStrings";

// ---------------------------------------------------------------------------
// Non-interpolated keys
// ---------------------------------------------------------------------------

const PHASE_3_PLAIN_KEYS = [
    "errors.notAssignedToItem",
    "errors.itemNotFound",
    "errors.bulkUpdateIdsRequired",
    "errors.invalidCategory",
    "errors.categoryNotFound",
    "errors.userNotActiveInWorkspace",
    "errors.tenantIdRequired",
    "errors.missingRequiredParams",
    "errors.memberNotFound",
    "errors.userTenantNotFound",
    "errors.invalidUserTenantData",
    "errors.tenantSlugRequired",
    "errors.tenantNotFound",
    "errors.alreadyWorkspaceMember",
    "errors.invitationSendFailed",
    "errors.confirmationRequired",
    "errors.pdfMissingRequiredFields",
    "errors.fileStorageDeleteFailed",
    "errors.eventsArrayRequired",
    "errors.otpCodeRequired",
    "errors.otpNoToken",
    "errors.otpTokenExpired",
    "errors.otpTooManyAttempts",
    "errors.userCreationFailed",
] as const;

describe("Phase 3 CRUD/admin/verifyOtp errors — EN strings match uiStrings", () => {
    it("errors.notAssignedToItem EN", () => {
        expect(serverT("errors.notAssignedToItem", {}, "en")).toBe(uiStrings.errors.notAssignedToItem.en);
    });
    it("errors.itemNotFound EN", () => {
        expect(serverT("errors.itemNotFound", {}, "en")).toBe(uiStrings.errors.itemNotFound.en);
    });
    it("errors.bulkUpdateIdsRequired EN", () => {
        expect(serverT("errors.bulkUpdateIdsRequired", {}, "en")).toBe(uiStrings.errors.bulkUpdateIdsRequired.en);
    });
    it("errors.invalidCategory EN", () => {
        expect(serverT("errors.invalidCategory", {}, "en")).toBe(uiStrings.errors.invalidCategory.en);
    });
    it("errors.userNotActiveInWorkspace EN", () => {
        expect(serverT("errors.userNotActiveInWorkspace", {}, "en")).toBe(uiStrings.errors.userNotActiveInWorkspace.en);
    });
    it("errors.tenantIdRequired EN", () => {
        expect(serverT("errors.tenantIdRequired", {}, "en")).toBe(uiStrings.errors.tenantIdRequired.en);
    });
    it("errors.missingRequiredParams EN", () => {
        expect(serverT("errors.missingRequiredParams", {}, "en")).toBe(uiStrings.errors.missingRequiredParams.en);
    });
    it("errors.memberNotFound EN", () => {
        expect(serverT("errors.memberNotFound", {}, "en")).toBe(uiStrings.errors.memberNotFound.en);
    });
    it("errors.userTenantNotFound EN", () => {
        expect(serverT("errors.userTenantNotFound", {}, "en")).toBe(uiStrings.errors.userTenantNotFound.en);
    });
    it("errors.invalidUserTenantData EN", () => {
        expect(serverT("errors.invalidUserTenantData", {}, "en")).toBe(uiStrings.errors.invalidUserTenantData.en);
    });
    it("errors.tenantSlugRequired EN", () => {
        expect(serverT("errors.tenantSlugRequired", {}, "en")).toBe(uiStrings.errors.tenantSlugRequired.en);
    });
    it("errors.tenantNotFound EN", () => {
        expect(serverT("errors.tenantNotFound", {}, "en")).toBe(uiStrings.errors.tenantNotFound.en);
    });
    it("errors.alreadyWorkspaceMember EN", () => {
        expect(serverT("errors.alreadyWorkspaceMember", {}, "en")).toBe(uiStrings.errors.alreadyWorkspaceMember.en);
    });
    it("errors.invitationSendFailed EN", () => {
        expect(serverT("errors.invitationSendFailed", {}, "en")).toBe(uiStrings.errors.invitationSendFailed.en);
    });
    it("errors.confirmationRequired EN", () => {
        expect(serverT("errors.confirmationRequired", {}, "en")).toBe(uiStrings.errors.confirmationRequired.en);
    });
    it("errors.pdfMissingRequiredFields EN", () => {
        expect(serverT("errors.pdfMissingRequiredFields", {}, "en")).toBe(uiStrings.errors.pdfMissingRequiredFields.en);
    });
    it("errors.fileStorageDeleteFailed EN", () => {
        expect(serverT("errors.fileStorageDeleteFailed", {}, "en")).toBe(uiStrings.errors.fileStorageDeleteFailed.en);
    });
    it("errors.eventsArrayRequired EN", () => {
        expect(serverT("errors.eventsArrayRequired", {}, "en")).toBe(uiStrings.errors.eventsArrayRequired.en);
    });
    it("errors.otpCodeRequired EN", () => {
        expect(serverT("errors.otpCodeRequired", {}, "en")).toBe(uiStrings.errors.otpCodeRequired.en);
    });
    it("errors.otpNoToken EN", () => {
        expect(serverT("errors.otpNoToken", {}, "en")).toBe(uiStrings.errors.otpNoToken.en);
    });
    it("errors.otpTokenExpired EN", () => {
        expect(serverT("errors.otpTokenExpired", {}, "en")).toBe(uiStrings.errors.otpTokenExpired.en);
    });
    it("errors.otpTooManyAttempts EN", () => {
        expect(serverT("errors.otpTooManyAttempts", {}, "en")).toBe(uiStrings.errors.otpTooManyAttempts.en);
    });
    it("errors.userCreationFailed EN", () => {
        expect(serverT("errors.userCreationFailed", {}, "en")).toBe(uiStrings.errors.userCreationFailed.en);
    });
});

describe("Phase 3 CRUD/admin/verifyOtp errors — ES strings (non-empty, not the key)", () => {
    for (const key of PHASE_3_PLAIN_KEYS) {
        it(`${key} ES is a non-empty string, not the key`, () => {
            const result = serverT(key, {}, "es");
            expect(result).toBeTruthy();
            expect(result).not.toBe(key);
            // Must be the value from uiStrings, not a fallback to EN
            const parts = key.split(".");
            const ns = parts[0] as keyof typeof uiStrings;
            const subKey = parts[1] as string;
            const nsObj = uiStrings[ns] as Record<string, { en: string; es: string }>;
            expect(result).toBe(nsObj[subKey]!.es);
        });
    }
});

// ---------------------------------------------------------------------------
// Interpolated keys — verify token substitution works in both locales
// ---------------------------------------------------------------------------

describe("Phase 3 interpolated error keys — tokens are substituted", () => {
    it("errors.invalidQueueName EN interpolates {{validNames}}", () => {
        const result = serverT("errors.invalidQueueName", { validNames: "alpha, beta" }, "en");
        expect(result).toContain("alpha, beta");
        expect(result).not.toContain("{{validNames}}");
    });

    it("errors.invalidQueueName ES interpolates {{validNames}}", () => {
        const result = serverT("errors.invalidQueueName", { validNames: "alpha, beta" }, "es");
        expect(result).toContain("alpha, beta");
        expect(result).not.toContain("{{validNames}}");
        expect(result).toBeTruthy();
    });

    it("errors.invalidQueueAction EN interpolates {{validActions}}", () => {
        const result = serverT("errors.invalidQueueAction", { validActions: "drain, retry, remove" }, "en");
        expect(result).toContain("drain, retry, remove");
        expect(result).not.toContain("{{validActions}}");
    });

    it("errors.invalidQueueAction ES interpolates {{validActions}}", () => {
        const result = serverT("errors.invalidQueueAction", { validActions: "drain, retry, remove" }, "es");
        expect(result).toContain("drain, retry, remove");
        expect(result).not.toContain("{{validActions}}");
    });

    it("errors.jobIdRequired EN interpolates {{action}}", () => {
        const result = serverT("errors.jobIdRequired", { action: "retry" }, "en");
        expect(result).toContain("retry");
        expect(result).not.toContain("{{action}}");
    });

    it("errors.jobIdRequired ES interpolates {{action}}", () => {
        const result = serverT("errors.jobIdRequired", { action: "retry" }, "es");
        expect(result).toContain("retry");
        expect(result).not.toContain("{{action}}");
    });

    it("errors.tooManyEvents EN interpolates {{max}} and {{received}}", () => {
        const result = serverT("errors.tooManyEvents", { max: 50, received: 75 }, "en");
        expect(result).toContain("50");
        expect(result).toContain("75");
        expect(result).not.toContain("{{max}}");
        expect(result).not.toContain("{{received}}");
    });

    it("errors.tooManyEvents ES interpolates {{max}} and {{received}}", () => {
        const result = serverT("errors.tooManyEvents", { max: 50, received: 75 }, "es");
        expect(result).toContain("50");
        expect(result).toContain("75");
        expect(result).not.toContain("{{max}}");
        expect(result).not.toContain("{{received}}");
    });

    it("errors.otpIncorrectCode EN interpolates {{remaining}}", () => {
        const result = serverT("errors.otpIncorrectCode", { remaining: 3 }, "en");
        expect(result).toContain("3");
        expect(result).not.toContain("{{remaining}}");
    });

    it("errors.otpIncorrectCode ES interpolates {{remaining}}", () => {
        const result = serverT("errors.otpIncorrectCode", { remaining: 3 }, "es");
        expect(result).toContain("3");
        expect(result).not.toContain("{{remaining}}");
    });
});

describe("Phase 3 errors — no undefined values in uiStrings", () => {
    const ALL_PHASE_3_KEYS = [
        ...PHASE_3_PLAIN_KEYS,
        "errors.invalidQueueName",
        "errors.invalidQueueAction",
        "errors.jobIdRequired",
        "errors.tooManyEvents",
        "errors.otpIncorrectCode",
    ] as const;

    for (const key of ALL_PHASE_3_KEYS) {
        it(`${key} has defined EN and ES leaves in uiStrings`, () => {
            const en = serverT(key, { validNames: "x", validActions: "x", action: "x", max: 1, received: 2, remaining: 1 }, "en");
            const es = serverT(key, { validNames: "x", validActions: "x", action: "x", max: 1, received: 2, remaining: 1 }, "es");
            expect(en).toBeDefined();
            expect(en).not.toBe(key);
            expect(es).toBeDefined();
            expect(es).not.toBe(key);
        });
    }
});
