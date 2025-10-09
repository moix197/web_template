/**
 * Price calculation utilities for handling tax, discounts, and total price calculations
 */

export interface PriceBreakdown {
    basePrice: number;
    taxAmount: number;
    discountAmount: number;
    subtotal: number;
    total: number;
}

export interface PriceCalculationInput {
    basePrice?: number;
    tax?: number; // Percentage (e.g., 21 for 21%)
    discount?: number; // Percentage (e.g., 10 for 10%)
    quantity?: number;
}

/**
 * Calculate total price with tax and discount
 * Tax is applied first, then discount
 * Formula: (basePrice + tax) - discount
 */
export function calculateTotalPrice({
    basePrice = 0,
    tax = 0,
    discount = 0,
    quantity = 1,
}: PriceCalculationInput): number {
    const taxAmount = (basePrice * tax) / 100;
    const subtotal = basePrice + taxAmount;
    const discountAmount = (subtotal * discount) / 100;
    const total = subtotal - discountAmount;

    return Math.round(total * quantity * 100) / 100; // Round to 2 decimals
}

/**
 * Get detailed breakdown of price calculation
 */
export function getPriceBreakdown({
    basePrice = 0,
    tax = 0,
    discount = 0,
    quantity = 1,
}: PriceCalculationInput): PriceBreakdown {
    const taxAmount = (basePrice * tax) / 100;
    const subtotal = basePrice + taxAmount;
    const discountAmount = (subtotal * discount) / 100;
    const total = (subtotal - discountAmount) * quantity;

    return {
        basePrice: Math.round(basePrice * 100) / 100,
        taxAmount: Math.round(taxAmount * 100) / 100,
        discountAmount: Math.round(discountAmount * 100) / 100,
        subtotal: Math.round(subtotal * 100) / 100,
        total: Math.round(total * 100) / 100,
    };
}

/**
 * Format price with currency symbol
 */
export function formatPrice(
    amount: number,
    currency: string = "USD"
): string {
    const symbols: Record<string, string> = {
        USD: "$",
        EUR: "€",
        ARS: "$",
    };

    const symbol = symbols[currency] || "$";
    return `${symbol}${amount.toFixed(2)}`;
}

/**
 * Generate human-readable calculation formula text
 */
export function formatCalculationFormula({
    basePrice = 0,
    tax = 0,
    discount = 0,
    quantity = 1,
    currency = "USD",
}: PriceCalculationInput & { currency?: string }): string {
    const breakdown = getPriceBreakdown({ basePrice, tax, discount, quantity });
    const parts: string[] = [];

    // Base price
    parts.push(`Base: ${formatPrice(breakdown.basePrice, currency)}`);

    // Tax
    if (tax > 0) {
        parts.push(
            `Tax (${tax}%): +${formatPrice(breakdown.taxAmount, currency)}`
        );
    }

    // Discount
    if (discount > 0) {
        parts.push(
            `Discount (${discount}%): -${formatPrice(breakdown.discountAmount, currency)}`
        );
    }

    // Quantity
    if (quantity > 1) {
        parts.push(`Qty: ×${quantity}`);
    }

    // Total
    parts.push(`Total: ${formatPrice(breakdown.total, currency)}`);

    return parts.join(" | ");
}
