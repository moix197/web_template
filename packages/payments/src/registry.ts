/**
 * Provider registry — the single place where payment provider factories are
 * registered and resolved.
 *
 * Adding a new provider is a two-step operation with no other code changes:
 *   1. Implement the `PaymentProvider` interface.
 *   2. Call `providerRegistry.register("<name>", factory)`.
 *
 * NOTE: No providers are registered in this file yet — registration happens in
 * later phases (PayPal in Phase 2, MercadoPago in Phase 4) to keep this phase a
 * pure type/infrastructure change.
 *
 * @package @moix197/payments
 */

import type { ProviderFactory } from "./interface";

/**
 * Maps provider names (e.g. "paypal", "mercadopago") to their factories.
 */
export class ProviderRegistry {
    private factories = new Map<string, ProviderFactory>();

    /**
     * Register a provider factory under a name.
     *
     * Re-registering an existing name overwrites the previous factory — this is
     * intentional so tests can register stubs without clearing global state.
     */
    register(name: string, factory: ProviderFactory): void {
        this.factories.set(name, factory);
    }

    /**
     * Resolve a registered provider factory by name.
     *
     * @throws Error if no provider is registered under `name`.
     */
    resolve(name: string): ProviderFactory {
        const factory = this.factories.get(name);
        if (!factory) {
            throw new Error(`Unknown payment provider: ${name}`);
        }
        return factory;
    }

    /** List the names of all registered providers. */
    list(): string[] {
        return Array.from(this.factories.keys());
    }
}

/**
 * Process-wide singleton registry. Provider modules register their factories
 * against this instance at import time (later phases).
 */
export const providerRegistry = new ProviderRegistry();
