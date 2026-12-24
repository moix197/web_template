/**
 * Categories whose records core protects. The product folder may not add fields
 * to them, and a product role may hold no right on them, not even to read.
 * Pure and client-safe (`configs.ts` imports it through `categoryChanges.ts`).
 */
export const PROTECTED_CATEGORIES: Readonly<Record<string, string>> = {
    invoices: "billing records",
    transactions: "billing records",
    payments: "billing records",
    subscriptions: "billing records",
    checkoutSessions: "billing records",
    paymentCustomers: "billing records",
    paymentMethods: "payment credentials",
    merchantAccounts: "payment credentials",
    emailIntegrations: "email account credentials",
    aiEmailDrafts: "drafts quote records of other categories",
    userActivity: "activity history",
    queueJobHistory: "job history",
    auditLogs: "activity history",
    users: "sign-in accounts",
};

export function isProtectedCategory(category: string): boolean {
    return Object.hasOwn(PROTECTED_CATEGORIES, category);
}
