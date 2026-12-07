/**
 * Pure helpers for grouping subscription plans by currency.
 * Safe to import from client and server code — no backend dependencies.
 */

export interface PlanRecord {
    tenantId: string;
    currency?: string | null;
    [key: string]: unknown;
}

/**
 * Groups plans by their normalized (uppercase) currency code.
 *
 * Free plans (where `plan[priceField] === 0`) appear in every currency group
 * so they are always visible regardless of which tab the user has selected.
 * Plans whose currency field is null, undefined, or missing are skipped when
 * building the key list, but if they are also free they still appear in every
 * group.
 *
 * @param plans     Array of plan documents. Each must have `tenantId`.
 * @param priceField  The field name that holds the numeric price (e.g. "price").
 * @returns Record keyed by uppercase currency code, each value being the
 *          filtered plan array for that tab. Returns `{}` for empty input.
 */
export function groupPlansByCurrency<T extends PlanRecord = PlanRecord>(
    plans: T[],
    priceField: string,
): Record<string, T[]> {
    if (!plans || plans.length === 0) {
        return {};
    }

    const freePlans = plans.filter((p) => p[priceField] === 0);

    const currencies = deriveUniqueCurrencies(plans);

    if (currencies.length === 0) {
        return {};
    }

    return buildCurrencyGroups(plans, currencies, freePlans, priceField);
}

function deriveUniqueCurrencies(plans: PlanRecord[]): string[] {
    const seen = new Set<string>();
    for (const plan of plans) {
        const raw = plan.currency;
        if (raw != null && raw !== "") {
            seen.add((raw as string).toUpperCase());
        }
    }
    return Array.from(seen);
}

function buildCurrencyGroups<T extends PlanRecord>(
    plans: T[],
    currencies: string[],
    freePlans: T[],
    priceField: string,
): Record<string, T[]> {
    const groups: Record<string, T[]> = {};

    for (const currency of currencies) {
        const paidForCurrency = plans.filter(
            (p) =>
                p[priceField] !== 0 &&
                p.currency != null &&
                (p.currency as string).toUpperCase() === currency,
        );
        groups[currency] = [...paidForCurrency, ...freePlans];
    }

    return groups;
}

/**
 * Resolves the default currency tab to pre-select.
 *
 * Prefers "USD" when present; otherwise returns the first element in the
 * supplied array; returns "" when the array is empty (no-switcher case).
 *
 * @param currencies Array of uppercase currency codes (e.g. ["EUR", "ARS"]).
 */
export function resolveDefaultPlanCurrency(currencies: string[]): string {
    if (currencies.length === 0) {
        return "";
    }
    if (currencies.includes("USD")) {
        return "USD";
    }
    return currencies[0];
}
