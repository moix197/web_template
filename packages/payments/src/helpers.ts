// Package-specific helpers for payment processing
import type { MercadoPagoCredentials } from "./types";

/**
 * Validate MercadoPago credentials format
 */
export function validateMercadoPagoCredentials(credentials: any): credentials is MercadoPagoCredentials {
    return (
        credentials &&
        typeof credentials.access_token === "string" &&
        credentials.access_token.trim().length > 0
    );
}

/**
 * Format external reference for payment tracking
 */
export function formatExternalReference(tenantId: string, invoiceId?: string, subscriptionId?: string): string {
    const reference = invoiceId || subscriptionId;
    return `${tenantId}:${reference}`;
}

/**
 * Parse external reference to extract tenant and reference IDs
 */
export function parseExternalReference(externalRef: string): { tenantId: string; referenceId: string } | null {
    if (!externalRef || !externalRef.includes(":")) {
        return null;
    }

    const [tenantId, referenceId] = externalRef.split(":", 2);

    if (!tenantId || !referenceId) {
        return null;
    }

    return { tenantId, referenceId };
}

/**
 * Generate webhook URL for environment
 */
export function generateWebhookUrl(baseUrl?: string): string {
    const base = baseUrl || process.env.WEBHOOK_BASE_URL || "http://localhost:3000";
    return `${base}/api/webhooks/mercadopago`;
}

/**
 * Validate currency code
 */
export function isValidCurrency(currency: string): boolean {
    const validCurrencies = ["ARS", "BRL", "CLP", "MXN", "COP", "PEN", "UYU", "USD"];
    return validCurrencies.includes(currency.toUpperCase());
}