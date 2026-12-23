import { createContext } from "react";
import type { DashboardContextValue } from "../types/dashboard.types";

// Leaf module holding only the React context object. Extracted from
// DashboardDataContextProvider.tsx so that hooks (useCategoryStatus,
// useDashboardData, etc.) can import the context without importing the
// provider file — avoiding the A↔B cycle between the provider and the
// hooks it composes.
//
// Runtime default is null (the value is `null` until a provider mounts).
// Consumer hooks throw a named error when the value is missing.
//
// Kept as an unchecked cast on purpose: most consumers (in dashboard, forms,
// base-ui and base-app) destructure `useContext(DashboardDataContext)` directly,
// so a `| null` type would force a null check into every one of them, and
// outside a provider they throw on that destructure either way.
export const DashboardDataContext = createContext<DashboardContextValue>(
    // eslint-disable-next-line no-restricted-syntax -- default is null until a provider mounts; see the note above
    null as unknown as DashboardContextValue,
);
