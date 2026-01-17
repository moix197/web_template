// useTenantData.ts
"use client";

import { useContext } from "react";
import { TenantDataContext } from "../providers/TentantDataContextProvider"; // adjust path as needed

/**
 * Hook to consume TenantDataContext
 * Provides the currently active tenant object, its industry,
 * and setters from the context.
 */
export function useTenantData() {
	const ctx = useContext(TenantDataContext);

	if (!ctx) {
		throw new Error("useTenantData must be used within a TenantDataContainer");
	}

	const { activeTenant, activeTenantIndustry, configsLoading } = ctx;

	return {
		activeTenant,
		activeTenantIndustry,
		configsLoading,
	};
}
