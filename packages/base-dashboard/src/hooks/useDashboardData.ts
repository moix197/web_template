// useDashboardData.ts
"use client";

import { useContext, useEffect, useRef } from "react";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";

/**
 * Loads and keeps a category's data in sync with DashboardDataContext.
 * - If data for the category already exists in context, it sets it immediately.
 * - Otherwise it calls context.getAllItems(category[, filter]) to fetch it.
 * - Optional: if `individualItem` is provided, it will pick that item from the list.
 *
 * @param category           string category name (must exist in config)
 * @param setData            React setState from the caller (receives either array or single item)
 * @param individualItem     optional item _id to pick from the list
 * @param individualFilter   optional filter passed to getAllItems
 */
export function useDashboardData(
	category: string,
	setData: (v: any) => void,
	individualItem: string | null = null,
	individualFilter: Record<string, any> | null = null
) {
	const ctx = useContext(DashboardDataContext);
	if (!ctx) {
		throw new Error(
			"useDashboardData must be used within DashboardDataContainer"
		);
	}

	// Track the latest request to avoid setting state from stale calls
	const reqIdRef = useRef(0);

	useEffect(() => {
		if (typeof category !== "string" || !category) return;

		// Pull current context slice once
		const slice = ctx[category];

		// Helper to apply the correct shape to consumer's setData
		const apply = (val: any) => {
			if (individualItem && Array.isArray(val)) {
				const found = val.find((it: any) => it?._id === individualItem) ?? null;
				setData(found);
			} else {
				setData(val ?? null);
			}
		};

		// If we already have data in context, use it immediately
		if (slice !== undefined && slice !== null) {
			apply(slice);
			return;
		}

		// Otherwise, fetch via the context's scoped getter
		let cancelled = false;
		const currentReq = ++reqIdRef.current;

		(async () => {
			// IMPORTANT: only fetch through context.getAllItems so tenant scoping rules apply
			const fetched = await ctx.getAllItems(category, individualFilter);
			if (cancelled) return;
			if (currentReq !== reqIdRef.current) return; // stale
			apply(fetched);
		})();

		return () => {
			cancelled = true;
		};
		// Only re-run when these change; don't depend on the whole ctx object
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		category,
		ctx.getAllItems,
		individualItem,
		individualFilter,
		ctx[category],
	]);
}

/*


import { useContext, useEffect } from "react";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";

const useDashboardData = async (
	category: any,
	setData: any,
	individualItem: any = false,
	individualFilter: any = null
) => {
	const context = useContext(DashboardDataContext);

	useEffect(() => {
		if (typeof category !== "string") return;
		//to set single item data
		if (individualItem && context[category]) {
			const item = context[category].find(
				(item: any) => item._id === individualItem
			);
			if (item) {
				setData(item);
				return;
			}
		}

		setData(context[category]);

		if (!context[category] ) {
			getAndSetData(setData, category);
		} else if (!context[category]) {
			fetchData();
		}
	}, [context, category, individualItem, individualFilter]); // Add category and fetchData as dependencies

	async function getAndSetData(setData: any, category: string) {
		const newData = await context.getAllItems(category);
		setData(newData);
	}

	const fetchData = async () => {
		const res = await fetch(`/api/getData?category=${category}`);
		const apiData = await res.json();
		setData(apiData.result.value);
	};
};

export { useDashboardData };
*/
