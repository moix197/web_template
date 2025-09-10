import {
	ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createContext } from "react";
import { getCall, mergeObjects } from "@moix197/base-ui";

const DashboardDataContext = createContext<any>(null);

export type DashboardConfig = {
	categories: { name: string; config: any }[];
	apiEndpoints?: { getData?: string };
};

// STABLE default to avoid new array identity each render
const DEFAULT_PRESERVE = Object.freeze(["users", "tenants"]);

function arraysHaveSameMembers(a: string[], b: string[]) {
	if (a.length !== b.length) return false;
	const sa = new Set(a);
	for (const x of b) if (!sa.has(x)) return false;
	return true;
}

type DashboardProps = {
	children: ReactNode;
	config: DashboardConfig;
	scopeKey?: string;
	preserveCategories?: string[];
	activeTenantId?: string;
	/** NEW: emits tenants list once per scopeKey when available */
	onTenantsReady?: (tenants: any, scopeKey?: string) => void;
};

function DashboardDataContainer({
	children,
	config,
	scopeKey,
	activeTenantId,
	preserveCategories = DEFAULT_PRESERVE,
	onTenantsReady,
}: DashboardProps) {
	const [isLoading, setIsLoading] = useState(false);
	const [dataByCategory, setDataByCategory] = useState<Record<string, any>>({});
	const inflightRef = useRef<Set<string>>(new Set());

	// Derive category names from config
	const categoryNames = useMemo(
		() => config.categories.map((c) => c.name),
		[config]
	);

	// Content-based keys (avoid identity churn)
	const catKey = useMemo(() => categoryNames.join("|"), [categoryNames]);
	const preserveKey = useMemo(
		() => [...preserveCategories].sort().join("|"),
		[preserveCategories]
	);

	// Ensure shape matches config (add/remove keys), but only when needed
	useEffect(() => {
		setDataByCategory((prev) => {
			const prevKeys = Object.keys(prev);
			if (arraysHaveSameMembers(prevKeys, categoryNames)) {
				return prev; // no change → avoid update loop
			}
			const next: Record<string, any> = {};
			for (const name of categoryNames) next[name] = prev[name] ?? null;
			return next;
		});
	}, [catKey]);

	// Selectively reset on tenant switch (preserve users/tenants)
	useEffect(() => {
		if (!scopeKey) return;
		const preserveSet = new Set(preserveCategories);

		setDataByCategory((prev) => {
			let changed = false;
			const next: Record<string, any> = {};
			for (const name of categoryNames) {
				const keep = preserveSet.has(name);
				const desired = keep ? prev[name] ?? null : null;
				if (prev[name] !== desired) changed = true;
				next[name] = desired;
			}
			return changed ? next : prev;
		});
		setIsLoading(false);
	}, [scopeKey, catKey, preserveKey]);

	const setCategoryData = useCallback((category: string, valueOrFn: any) => {
		setDataByCategory((prev) => {
			const curr = prev[category];
			const nextVal =
				typeof valueOrFn === "function" ? valueOrFn(curr) : valueOrFn;
			if (curr === nextVal) return prev;
			return { ...prev, [category]: nextVal };
		});
	}, []);

	// Protect against stale responses across tenant switches
	const lastReqIdRef = useRef(0);

	async function getAllItems(category: string, data: any = null) {
		if (
			!category ||
			(!preserveCategories.includes(category) && !activeTenantId)
		)
			return;

		// avoid overlapping calls for the same category/tenant
		const key = `${category}::${activeTenantId || "none"}`;
		if (inflightRef.current.has(key)) return;
		// if we already have data for this category, don't fetch again
		if (Array.isArray((dataByCategory as any)[category])) return;

		inflightRef.current.add(key);
		const reqId = ++lastReqIdRef.current;
		setIsLoading(true);

		const response = await getCall("/api/getData", {
			category,
			activeTenantId: activeTenantId ? activeTenantId : null,
		});

		if (reqId !== lastReqIdRef.current) {
			inflightRef.current.delete(key);
			return; // ignore stale response
		}
		if (response?.err) {
			console.error(
				"Error fetching data:",
				response.err?.message || response.err
			);
		} else {
			setCategoryData(category, response?.result?.value ?? null);
		}

		setIsLoading(false);
		inflightRef.current.delete(key);

		// 🔇 IMPORTANT: remove the heavy log (it retains big objects in console memory)
		// console.log("response", response);
		return response?.result?.value;
	}
	function updateFrontData(
		category: string,
		id: string,
		data: any,
		isError: boolean
	) {
		if (isError) return;
		setCategoryData(category, (curr: any[] = []) => {
			const list = curr || [];
			const idx = list.findIndex((it: any) => it._id == id);
			if (idx === -1) return list;
			const next = list.slice();
			next[idx] = mergeObjects(next[idx], data);
			return next;
		});
	}

	function attachItemToFrontData(
		category: string,
		id: string,
		data: any,
		isError: boolean
	) {
		if (isError) return;
		setCategoryData(category, (curr: any[] = []) => [
			{ ...data, _id: id },
			...(curr || []),
		]);
	}

	// ---- NEW: Emit tenants once per scopeKey when available ----
	const emittedTenantsForKeyRef = useRef<string | null>(null);
	const tenantsData = (dataByCategory as any)?.tenants;

	useEffect(() => {
		if (!onTenantsReady || !scopeKey) return;
		if (tenantsData == null) return;
		if (emittedTenantsForKeyRef.current === scopeKey) return; // already emitted for this tenant context
		onTenantsReady(tenantsData, scopeKey);
		emittedTenantsForKeyRef.current = scopeKey;
	}, [onTenantsReady, scopeKey, tenantsData]);
	// ------------------------------------------------------------

	const ctxValue = useMemo(
		() => ({
			...dataByCategory,
			config: config.categories.reduce((acc: Record<string, any>, cat) => {
				acc[cat.name] = cat.config;
				return acc;
			}, {}),
			isLoading,
			getAllItems,
			updateFrontData,
			attachItemToFrontData,
		}),
		[dataByCategory, config, isLoading]
	);

	return (
		<DashboardDataContext.Provider value={ctxValue}>
			{children}
		</DashboardDataContext.Provider>
	);
}

export { DashboardDataContext, DashboardDataContainer };
