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
export const DashboardDataContext = createContext<DashboardContextValue>(
    null as unknown as DashboardContextValue,
);
