import { describe, it, expect } from "vitest";
import { toPublicMerchantAccount } from "../helpers/publicMerchantAccount";

function makeMerchantAccount(overrides: Record<string, unknown> = {}) {
    return {
        _id: "ma1",
        tenantId: "tenant1",
        provider: "paypal",
        mode: "live",
        status: "connected",
        supportedCurrencies: ["USD"],
        defaultCurrency: "USD",
        credentials: {
            pp_client_id: "public-client-id",
            pp_client_secret: "super-secret",
            pp_merchant_id: "merchant",
            mp_access_token: "mp-secret",
        },
        webhookSecret: "whsec",
        meta: { internal: true },
        ...overrides,
    };
}

describe("toPublicMerchantAccount", () => {
    it("keeps only the public client id from credentials", () => {
        const out = toPublicMerchantAccount(makeMerchantAccount());
        expect(out.credentials).toEqual({ pp_client_id: "public-client-id" });
        expect(out).toEqual(
            expect.objectContaining({ _id: "ma1", provider: "paypal", status: "connected" }),
        );
    });

    it("drops webhookSecret, meta and any unknown fields", () => {
        const out = toPublicMerchantAccount(makeMerchantAccount({ extra: "x" }));
        expect(out).not.toHaveProperty("webhookSecret");
        expect(out).not.toHaveProperty("meta");
        expect(out).not.toHaveProperty("extra");
        expect(JSON.stringify(out)).not.toContain("secret");
    });

    it("returns empty credentials when they are still encrypted (string)", () => {
        const out = toPublicMerchantAccount(makeMerchantAccount({ credentials: "enc:abc" }));
        expect(out.credentials).toEqual({});
    });
});
