/**
 * Pure helper that decides whether the dashboard layout should render the
 * `ContentAreaSkeleton` instead of its children.
 *
 * Extracted from `apps/base-app/src/app/dashboard/layout.tsx` so the gating
 * truth-table is unit-testable and the regression (accept-invite stuck on
 * skeleton forever) is locked down by an explicit test case.
 *
 * The types are intentionally narrow string-unions defined locally — this
 * package must not import from `@moix197/dashboard` (would create a circular
 * dependency). Callers can pass `configState?.status` and
 * `useCategoryStatus(...).phase` straight through.
 */

export type ConfigPhase = "idle" | "loading" | "success" | "error";

export type CategoryPhase =
	| "idle"
	| "loading"
	| "success"
	| "error"
	| "invalidated";

export interface ShouldShowDashboardSkeletonInput {
	configStatus: ConfigPhase | undefined;
	userTenantsPhase: CategoryPhase | undefined;
	hasActiveTenant: boolean;
}

// The `hasActiveTenant` guard exists because `useDataFetcher` early-returns
// for non-preserved categories when `tenantId` is empty (documented design,
// see `useCategoryStatus.ts` "Decision 1"). On global dashboard routes
// (e.g. `/dashboard/acceptinvite`) the userTenants fetch never dispatches,
// so the phase is `"idle"` forever. Without this guard the skeleton would
// mask the page indefinitely — the exact bug Phase 1 fixes.
export function shouldShowDashboardSkeleton({
	configStatus,
	userTenantsPhase,
	hasActiveTenant,
}: ShouldShowDashboardSkeletonInput): boolean {
	if (configStatus === "idle" || configStatus === "loading") return true;
	if (!hasActiveTenant) return false;
	return (
		userTenantsPhase === "idle" ||
		userTenantsPhase === "loading" ||
		userTenantsPhase === "invalidated"
	);
}
