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

        expect(account.credentials).toEqual({ pp_client_id: "public-client-id" });
        expect(account).not.toHaveProperty("webhookSecret");
        expect(account).not.toHaveProperty("meta");
        expect(account).toEqual(
            expect.objectContaining({ provider: "paypal", status: "connected" }),
        );
    });

    it("pins reads to the system tenant", async () => {
        vi.mocked(getDataFromDb).mockResolvedValueOnce([]);
        await fetchSystemCategory("plans");
        expect(vi.mocked(getDataFromDb).mock.calls[0][0].data).toEqual({
            tenantId: SYSTEM_TENANT_ID,
        });
    });

    it("rejects categories without a public projection", async () => {
        expect(isValidSystemCategory("paymentMethods")).toBe(false);
        expect(isValidSystemCategory("__proto__")).toBe(false);
        await expect(fetchSystemCategory("paymentMethods")).rejects.toThrow();
        expect(getDataFromDb).not.toHaveBeenCalled();
    });
});
