import React from "react";
import {
    getPriceBreakdown,
    formatPrice,
    type PriceCalculationInput,
} from "@moix197/helpers/src/priceCalculations";
import { Badge } from "../ui/badge";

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
                className={`text-xs text-muted-foreground italic ${className}`}
                data-testid="price-breakdown-empty"
            >
                Enter base price to see calculation
            </div>
        );
    }

    return (
        <div
            className={`text-xs font-mono ${className}`}
            data-testid="price-breakdown"
        >
            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 sm:items-center">
                {/* Base Price */}
                <span className="font-semibold text-secondary">
                    Base: {formatPrice(breakdown.basePrice, currency)}
                </span>

                {/* Tax */}
                {tax > 0 && (
                    <div className="flex items-center">
                        <span className="mr-2 text-xl font-bold text-foreground opacity-70">
                            +
                        </span>
                        <Badge variant="success">
                            Tax ({tax}%):{" "}
                            {formatPrice(breakdown.taxAmount, currency)}
                        </Badge>
                    </div>
                )}

                {/* Discount */}
                {discount > 0 && (
                    <div className="flex items-center">
                        <span className="mr-2 text-xl font-bold text-foreground opacity-70">
                            -
                        </span>
                        <Badge variant="destructive">
                            Discount ({discount}%):{" "}
                            {formatPrice(breakdown.discountAmount, currency)}
                        </Badge>
                    </div>
                )}

                {/* Quantity */}
                {quantity > 1 && (
                    <>
                        <span className="text-xl font-bold text-foreground opacity-70">
                            ×
                        </span>
                        <Badge variant="info">Qty: {quantity}</Badge>
                    </>
                )}

                {/* Equals */}
                <div className="flex items-center">
                    <span className="mr-2 text-xl font-bold text-foreground opacity-70">
                        =
                    </span>

                    {/* Total */}
                    <span className="text-lg font-bold text-secondary">
                        Total {formatPrice(breakdown.total, currency)}
                    </span>
                </div>
            </div>
        </div>
    );
}
