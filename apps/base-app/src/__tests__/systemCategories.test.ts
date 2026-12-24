import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@moix197/db/server", () => ({
    getDataFromDb: vi.fn(),
}));

vi.mock("@moix197/next-server", () => ({
    UserFacingError: class UserFacingError extends Error {},
}));

vi.mock("@/data/models/models", () => ({
    basicModels: {},
}));

// The real projection, without loading the whole payments server barrel.
vi.mock("@moix197/payments/server", async () => {
    const mod = await import("@moix197/payments/src/helpers/publicMerchantAccount");
    return { toPublicMerchantAccount: mod.toPublicMerchantAccount };
});

import { getDataFromDb } from "@moix197/db/server";
import {
    fetchSystemCategory,
    isValidSystemCategory,
} from "../app/api/global/data/systemCategories";

const SYSTEM_TENANT_ID = "64b7f0c2a1b2c3d4e5f60718";

function makeMerchantAccount(overrides: Record<string, unknown> = {}) {
    return {
        _id: "64b7f0c2a1b2c3d4e5f60719",
        tenantId: SYSTEM_TENANT_ID,
        provider: "paypal",
        mode: "sandbox",
        status: "connected",
        supportedCurrencies: ["USD"],
        defaultCurrency: "USD",
        webhookSecret: "whsec",
        meta: { internal: true },
        credentials: {
            pp_client_id: "public-client-id",
            pp_client_secret: "secret",
            mp_access_token: "APP_USR-secret",
        },
        ...overrides,
    };
}

describe("fetchSystemCategory", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        process.env.SYSTEM_TENANT_ID = SYSTEM_TENANT_ID;
    });

    it("strips secrets from merchant accounts", async () => {
        vi.mocked(getDataFromDb).mockResolvedValueOnce([makeMerchantAccount()]);

        const [account] = await fetchSystemCategory("merchantAccounts");

        expect(account!.credentials).toEqual({ pp_client_id: "public-client-id" });
        expect(account).not.toHaveProperty("webhookSecret");
        expect(account).not.toHaveProperty("meta");
        expect(account).toEqual(
            expect.objectContaining({ provider: "paypal", status: "connected" }),
        );
    });

    // Regression: plans were returned whole, `meta` included, to anyone.
    it("returns only the public fields of a plan", async () => {
        const shown = {
            _id: "64b7f0c2a1b2c3d4e5f60720", tenantId: SYSTEM_TENANT_ID, seqId: 1, code: "PRO", name: "Pro",
            desc: "", price: 20, currency: "USD", interval: "month", intervalCount: 1, status: "active",
            features: [{ description: "x" }], entitlements: ["a"], limits: { users: 5 },
        };
        const hidden = { meta: { pp_plan_id: "P-1" }, paymentMethods: ["x"], allowedAddons: ["y"], addedLater: "z" };
        vi.mocked(getDataFromDb).mockResolvedValueOnce([{ ...shown, ...hidden }]);

        await expect(fetchSystemCategory("plans")).resolves.toEqual([shown]);
    });

    it("pins reads to the system tenant", async () => {
        vi.mocked(getDataFromDb).mockResolvedValueOnce([]);
        await fetchSystemCategory("plans");
        expect(vi.mocked(getDataFromDb).mock.calls[0]![0].data).toEqual({
            tenantId: SYSTEM_TENANT_ID,
        });
    });

    // Regression: an unset SYSTEM_TENANT_ID made the filter `{ tenantId: undefined }`,
    // which drops the key and returns every tenant's rows (unauthenticated endpoint).
    it.each([undefined, "", "not-an-id", "64b7f0c2a1b2c3d4e5f6071"])(
        "throws without reading when SYSTEM_TENANT_ID is %s",
        async (value) => {
            if (value === undefined) delete process.env.SYSTEM_TENANT_ID;
            else process.env.SYSTEM_TENANT_ID = value;

            await expect(fetchSystemCategory("plans")).rejects.toThrow("SYSTEM_TENANT_ID");
            expect(getDataFromDb).not.toHaveBeenCalled();
        },
    );

    it("rejects categories without a public projection", async () => {
        expect(isValidSystemCategory("paymentMethods")).toBe(false);
        expect(isValidSystemCategory("__proto__")).toBe(false);
        await expect(fetchSystemCategory("paymentMethods")).rejects.toThrow();
        expect(getDataFromDb).not.toHaveBeenCalled();
    });
});
