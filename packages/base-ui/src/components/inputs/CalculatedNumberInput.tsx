"use client";

import React, { useEffect, useState } from "react";
import { PriceCalculationBreakdown } from "../calculations/PriceCalculationBreakdown";
import { calculateTotalPrice } from "@moix197/helpers/src/priceCalculations";
import { Input } from "../forms/Input";
import { Separator } from "../ui/separator";

export interface CalculatedNumberInputProps {
    // Standard form input props
    value?: number;
    setValue: (value: number) => void;
    name: string;
    label?: string;

    // Calculation configuration
    calculation: "priceWithTaxAndDiscount" | "priceWithTaxDiscountAndQuantity";

    // Field values - flexible structure, any field names
    fieldValues: Record<string, unknown> & { currency?: string };

    // Optional props
    disabled?: boolean;
    className?: string;
}

/**
 * Self-contained calculated input that:
 * 1. Watches dependency field values
 * 2. Calculates result automatically
 * 3. Updates parent form via setValue
 * 4. Shows calculation breakdown on top
 */
export function CalculatedNumberInput({
    value = 0,
    setValue,
    name,
    label = "Total Price",
    calculation,
    fieldValues,
    disabled = true,
    className = "",
}: CalculatedNumberInputProps) {
    const [calculatedValue, setCalculatedValue] = useState<number>(0);

    // Extract standard calculation parameters from fieldValues
    const basePrice = Number(fieldValues.basePrice) || 0;
    const tax = Number(fieldValues.tax) || 0;
    const discount = Number(fieldValues.discount) || 0;
    const quantity = Number(fieldValues.quantity) || 1;
    const currency = fieldValues.currency || "USD";

    // Auto-calculate when field values change
    useEffect(() => {
        let newValue = 0;

        if (calculation === "priceWithTaxAndDiscount") {
            newValue = calculateTotalPrice({
                basePrice,
                tax,
                discount,
                quantity: 1, // No quantity multiplication for addons
            });
        } else if (calculation === "priceWithTaxDiscountAndQuantity") {
            newValue = calculateTotalPrice({
                basePrice,
                tax,
                discount,
                quantity,
            });
        }

        setCalculatedValue(newValue);

        // Update parent form state
        if (newValue !== value) {
            setValue(newValue);
        }
    }, [basePrice, tax, discount, quantity, calculation, setValue, value]);

    return (
        <div className={`w-full ${className}`}>
            {/* Label */}
            {label && (
                <label
                    htmlFor={name}
                    className="block text-sm font-medium text-secondary uppercase mb-1"
                >
                    {label}
                </label>
            )}

            {/* Calculation Breakdown */}
            <div className="mb-3 p-3 bg-primary rounded border border-gray-600">
                <PriceCalculationBreakdown
                    basePrice={basePrice}
                    tax={tax}
                    discount={discount}
                    quantity={
                        calculation === "priceWithTaxDiscountAndQuantity"
                            ? quantity
                            : 1
                    }
                    currency={currency}
                />
            </div>

            {/* Separator */}
            <Separator className="my-3 hidden" />

            {/* Disabled Number Input (read-only display) */}
            <Input
                id={name}
                name={name}
                type="number"
                value={calculatedValue.toFixed(2)}
                disabled={disabled}
                readOnly
                className="font-semibold hidden"
                aria-label={`${label} (auto-calculated)`}
            />

            {/* Hidden input for form submission */}
            <input
                type="hidden"
                name={`${name}_calculated`}
                value={calculatedValue}
            />
        </div>
    );
}
