import { describe, it, expect, beforeEach } from "vitest";
import { ProviderRegistry } from "../registry";
import type { PaymentProvider, ProviderFactory } from "../interface";

/**
 * A minimal stub provider — every method is present so the object structurally
 * satisfies `PaymentProvider`, but the registry tests only care about identity
 * and resolution, not behaviour.
 */
function makeStubProvider(name: string): PaymentProvider {
    const notImplemented = async (): Promise<never> => {
        throw new Error(`${name}: not implemented in stub`);
    };
    return {
        createOneTimePayment: notImplemented as any,
        capturePayment: notImplemented as any,
        getPaymentDetails: notImplemented as any,
        createSubscriptionPlan: notImplemented as any,
        createSubscription: notImplemented as any,
        getSubscriptionDetails: notImplemented as any,
        cancelSubscription: notImplemented as any,
        verifyWebhookSignature: notImplemented as any,
        parseWebhookEvent: notImplemented as any,
    };
}

describe("ProviderRegistry", () => {
    let registry: ProviderRegistry;

    beforeEach(() => {
        registry = new ProviderRegistry();
    });

    it("resolves the exact factory that was registered", () => {
        const factory: ProviderFactory = ({ tenantId }) =>
            makeStubProvider(`stub:${tenantId}`);
        registry.register("stub", factory);

        const resolved = registry.resolve("stub");

        expect(resolved).toBe(factory);
    });

    it("invokes the resolved factory with merchantAccount + tenantId", () => {
        const provider = makeStubProvider("paypal");
        const calls: Array<{ merchantAccount: any; tenantId: string }> = [];
        const factory: ProviderFactory = (deps) => {
            calls.push(deps);
            return provider;
        };
        registry.register("paypal", factory);

        const result = registry
            .resolve("paypal")({ merchantAccount: { id: "m1" }, tenantId: "t1" });

        expect(result).toBe(provider);
        expect(calls).toEqual([
            { merchantAccount: { id: "m1" }, tenantId: "t1" },
        ]);
    });

    it("throws on an unknown provider name", () => {
        expect(() => registry.resolve("nope")).toThrowError(
            "Unknown payment provider: nope"
        );
    });

    it("lists the names of all registered providers", () => {
        expect(registry.list()).toEqual([]);

        registry.register("paypal", () => makeStubProvider("paypal"));
        registry.register("mercadopago", () => makeStubProvider("mercadopago"));

        expect(registry.list().sort()).toEqual(["mercadopago", "paypal"]);
    });

    it("overwrites a factory when re-registering the same name", () => {
        const first: ProviderFactory = () => makeStubProvider("first");
        const second: ProviderFactory = () => makeStubProvider("second");

        registry.register("paypal", first);
        registry.register("paypal", second);

        expect(registry.resolve("paypal")).toBe(second);
        expect(registry.list()).toEqual(["paypal"]);
    });
});
