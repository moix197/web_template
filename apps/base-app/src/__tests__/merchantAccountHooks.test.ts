/**
 * merchantAccounts update hooks (forms.update.beforeUpdate), run through the
 * hook engine the way /api/update runs them (DI read mock, no DB).
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

import { runConfigActions } from "@moix197/helpers/server";
import merchantAccount from "@/data/config/merchantAccount";
import { makeFakeModel } from "../../../../packages/db/src/__tests__/fakes";

const TENANT_ID = "64b000000000000000000001";
const ACCOUNT_ID = "64b0000000000000000000m1";
const user = { userTenant: { _id: "64b0000000000000000000a1", tenantId: { _id: TENANT_ID } } };

function makeStoredAccount(overrides: Record<string, unknown> = {}) {
    return { _id: ACCOUNT_ID, tenantId: TENANT_ID, provider: "mercadopago", status: "connected", ...overrides };
}

function updateAccount(data: Record<string, unknown>, stored = makeStoredAccount()) {
    const getCb = vi.fn().mockResolvedValue(stored);
    const result = runConfigActions({
        config: merchantAccount.forms.update.beforeUpdate,
        values: { ...data, _id: ACCOUNT_ID, tenantId: TENANT_ID },
        changedFields: Object.keys(data),
        user,
        getCb,
        models: { merchantAccounts: makeFakeModel() },
    });
    return { getCb, result };
}

describe("merchantAccounts update: provider currency constraint", () => {
    it("rejects currencies the stored provider cannot charge in (provider not in the payload)", async () => {
        const { getCb, result } = updateAccount({ supportedCurrencies: ["USD"] });
        await expect(result).rejects.toThrow('Provider "mercadopago" does not support currencies: USD');
        expect(getCb).toHaveBeenCalledWith(expect.objectContaining({ category: "merchantAccounts", data: { _id: ACCOUNT_ID } }));
    });

    it("rejects when the payload carries the provider", async () => {
        const { getCb, result } = updateAccount({ provider: "mercadopago", supportedCurrencies: ["EUR"] });
        await expect(result).rejects.toThrow("does not support currencies: EUR");
        expect(getCb).not.toHaveBeenCalled();
    });

    it("accepts a supported currency", async () => {
        const { result } = updateAccount({ supportedCurrencies: ["ARS"] });
        await expect(result).resolves.toEqual(expect.objectContaining({ resultValues: expect.objectContaining({ provider: "mercadopago" }) }));
    });
});
