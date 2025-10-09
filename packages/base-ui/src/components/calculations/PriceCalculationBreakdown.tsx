import React from "react";
import {
    getPriceBreakdown,
    formatPrice,
    type PriceCalculationInput,
} from "@moix197/helpers/src/priceCalculations";

export interface PriceCalculationBreakdownProps extends PriceCalculationInput {
    currency?: string;
    className?: string;
}

/**
 * Reusable component that displays a breakdown of price calculations
 * Shows: Base price + Tax - Discount × Quantity = Total
 *
 * Example: "Base: $100 | Tax (21%): +$21 | Discount (10%): -$11 | Qty: ×2 | Total: $220"
 */
export function PriceCalculationBreakdown({
    basePrice = 0,
    tax = 0,
    discount = 0,
    quantity = 1,
    currency = "USD",
    className = "",
}: PriceCalculationBreakdownProps) {
    const breakdown = getPriceBreakdown({
        basePrice,
        tax,
        discount,
        quantity,
    });

    // Don't render if no base price
    if (basePrice === 0) {
        return (
            <div
                className={`text-xs text-gray-500 italic ${className}`}
                data-testid="price-breakdown-empty"
            >
                Enter base price to see calculation
            </div>
        );
    }

    return (
        <div
            className={`text-xs text-gray-600 font-mono ${className}`}
            data-testid="price-breakdown"
        >
            <div className="flex flex-wrap gap-2 items-center">
                {/* Base Price */}
                <span className="font-semibold text-secondary">
                    Base: {formatPrice(breakdown.basePrice, currency)}
                </span>

                {/* Tax */}
                {tax > 0 && (
                    <>
                        <span className="text-gray-400">+</span>
                        <span className="text-green-600">
                            Tax ({tax}%):{" "}
                            {formatPrice(breakdown.taxAmount, currency)}
                        </span>
                    </>
                )}

                {/* Discount */}
                {discount > 0 && (
                    <>
                        <span className="text-gray-400">-</span>
                        <span className="text-red-600">
                            Discount ({discount}%):{" "}
                            {formatPrice(breakdown.discountAmount, currency)}
                        </span>
                    </>
                )}

                {/* Quantity */}
                {quantity > 1 && (
                    <>
                        <span className="text-gray-400">×</span>
                        <span className="text-blue-600">Qty: {quantity}</span>
                    </>
                )}

                {/* Equals */}
                <span className="text-gray-400">=</span>

                {/* Total */}
                <span className="font-bold text-secondary text-sm">
                    Total: {formatPrice(breakdown.total, currency)}
                </span>
            </div>
        </div>
    );
}
