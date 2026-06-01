import { describe, it, expect } from "vitest";
import {
    PROVIDER_CURRENCY_DEFAULTS,
    getProviderSupportedCurrencies,
    isCurrencySupportedByAccount,
    getEligibleMerchantAccounts,
    type MerchantAccountForGating,
} from "../providerCurrencyHelpers";

interface AccountFixture extends MerchantAccountForGating {
    tenantId: string;
}

function makeAccount(overrides?: Partial<AccountFixture>): AccountFixture {
    return {
        _id: "acc-1",
        tenantId: "tenant-1",
        provider: "mercadopago",
        status: "connected",
        ...overrides,
    };
}

describe("getProviderSupportedCurrencies", () => {
    it("returns the account override list when supportedCurrencies is non-empty", () => {
        expect(
            getProviderSupportedCurrencies("mercadopago", {
                supportedCurrencies: ["EUR"],
            }),
        ).toEqual(["EUR"]);
    });

    it("falls back to PROVIDER_CURRENCY_DEFAULTS for mercadopago", () => {
        expect(getProviderSupportedCurrencies("mercadopago")).toEqual(["ARS"]);
    });

    it("falls back to PROVIDER_CURRENCY_DEFAULTS for paypal", () => {
        expect(getProviderSupportedCurrencies("paypal")).toEqual(
            PROVIDER_CURRENCY_DEFAULTS.paypal,
        );
    });

    it("returns [] for an unknown provider", () => {
        expect(getProviderSupportedCurrencies("stripe")).toEqual([]);
    });

    it("falls back to provider defaults when supportedCurrencies is an empty array", () => {
        expect(
            getProviderSupportedCurrencies("mercadopago", {
                supportedCurrencies: [],
            }),
        ).toEqual(["ARS"]);
    });
});

describe("isCurrencySupportedByAccount", () => {
    it("is true for mercadopago + ARS (default)", () => {
        expect(
            isCurrencySupportedByAccount({ provider: "mercadopago" }, "ARS"),
        ).toBe(true);
    });

    it("is false for mercadopago + USD (default — MP rejects non-ARS)", () => {
        expect(
            isCurrencySupportedByAccount({ provider: "mercadopago" }, "USD"),
        ).toBe(false);
    });

    it("is true for paypal + USD (default)", () => {
        expect(
            isCurrencySupportedByAccount({ provider: "paypal" }, "USD"),
        ).toBe(true);
    });

    it("is false for paypal + ARS (default)", () => {
        expect(
            isCurrencySupportedByAccount({ provider: "paypal" }, "ARS"),
        ).toBe(false);
    });

    it("is true when the account overrides supportedCurrencies with ['EUR'] and currency is EUR", () => {
        expect(
            isCurrencySupportedByAccount(
                { provider: "mercadopago", supportedCurrencies: ["EUR"] },
                "EUR",
            ),
        ).toBe(true);
    });

    it("is case-insensitive (lowercase 'ars' matches 'ARS')", () => {
        expect(
            isCurrencySupportedByAccount({ provider: "mercadopago" }, "ars"),
        ).toBe(true);
    });
});

describe("getEligibleMerchantAccounts", () => {
    it("returns connected + currency-matching accounts (happy path)", () => {
        const mp = makeAccount({ _id: "mp", provider: "mercadopago" });
        const pp = makeAccount({ _id: "pp", provider: "paypal" });
        expect(getEligibleMerchantAccounts([mp, pp], "ARS")).toEqual([mp]);
    });

    it("filters out disconnected accounts (status !== 'connected')", () => {
        const disconnected = makeAccount({
            _id: "mp",
            provider: "mercadopago",
            status: "pending",
        });
        expect(getEligibleMerchantAccounts([disconnected], "ARS")).toEqual([]);
    });

    it("filters out currency mismatch", () => {
        const mp = makeAccount({ _id: "mp", provider: "mercadopago" });
        expect(getEligibleMerchantAccounts([mp], "USD")).toEqual([]);
    });

    it("returns [] for empty input", () => {
        expect(getEligibleMerchantAccounts([], "USD")).toEqual([]);
    });

    it("returns [] when no account is eligible", () => {
        const mp = makeAccount({ _id: "mp", provider: "mercadopago" });
        const pp = makeAccount({
            _id: "pp",
            provider: "paypal",
            status: "pending",
        });
        expect(getEligibleMerchantAccounts([mp, pp], "USD")).toEqual([]);
    });

    it("matches a USD plan to a connected paypal account only", () => {
        const mp = makeAccount({ _id: "mp", provider: "mercadopago" });
        const pp = makeAccount({ _id: "pp", provider: "paypal" });
        expect(getEligibleMerchantAccounts([mp, pp], "USD")).toEqual([pp]);
    });

    it("treats a mercadopago account whose supportedCurrencies override is ['USD'] as eligible for a USD plan (override beats provider default)", () => {
        const mpOverride = makeAccount({
            _id: "mp-usd",
            tenantId: "tenant-1",
            provider: "mercadopago",
            status: "connected",
            supportedCurrencies: ["USD"],
        });
        expect(getEligibleMerchantAccounts([mpOverride], "USD")).toEqual([
            mpOverride,
        ]);
    });
});

describe("route-context guard scenarios (Phase 3 predicate parity)", () => {
    it("MP + ARS → true", () => {
        const account = makeAccount({ provider: "mercadopago" });
        expect(isCurrencySupportedByAccount(account, "ARS")).toBe(true);
    });

    it("MP + USD → false (failure path)", () => {
        const account = makeAccount({ provider: "mercadopago" });
        expect(isCurrencySupportedByAccount(account, "USD")).toBe(false);
    });

    it("PayPal + USD → true", () => {
        const account = makeAccount({ provider: "paypal" });
        expect(isCurrencySupportedByAccount(account, "USD")).toBe(true);
    });

    it("PayPal + ARS → false (default fallback, failure path)", () => {
        const account = makeAccount({ provider: "paypal" });
        expect(isCurrencySupportedByAccount(account, "ARS")).toBe(false);
    });

    it("account with custom supportedCurrencies ['EUR'] → EUR matches, USD does not", () => {
        const account = makeAccount({
            provider: "paypal",
            supportedCurrencies: ["EUR"],
        });
        expect(isCurrencySupportedByAccount(account, "EUR")).toBe(true);
        expect(isCurrencySupportedByAccount(account, "USD")).toBe(false);
    });
});
