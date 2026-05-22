import { describe, it, expect } from "vitest";
import { shouldShowDashboardSkeleton } from "../dashboardLoadingState";

/**
 * Phase 1 — accept-invite skeleton-forever fix.
 *
 * Pinned contract:
 *   - Skeleton is forced while config is `"idle"` or `"loading"`, regardless
 *     of tenant context.
 *   - The userTenants readiness gate only applies when there is an active
 *     tenant — otherwise the fetch never dispatches (documented design) and
 *     the layout would otherwise mask the page forever.
 *   - `"invalidated"` is treated as loading for UI purposes — a re-fetch is
 *     imminent.
 *
 * The case `(success, idle, hasActiveTenant=false) → false` is the explicit
 * regression guard for the accept-invite bug.
 */
describe("shouldShowDashboardSkeleton — config gate", () => {
	it("config-loading → true regardless of tenant (with tenant)", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "loading",
				userTenantsPhase: "success",
				hasActiveTenant: true,
			}),
		).toBe(true);
	});

	it("config-loading → true regardless of tenant (no tenant)", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "loading",
				userTenantsPhase: "idle",
				hasActiveTenant: false,
			}),
		).toBe(true);
	});

	it("config-idle → true regardless of tenant (with tenant)", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "idle",
				userTenantsPhase: "success",
				hasActiveTenant: true,
			}),
		).toBe(true);
	});

	it("config-idle → true regardless of tenant (no tenant)", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "idle",
				userTenantsPhase: "idle",
				hasActiveTenant: false,
			}),
		).toBe(true);
	});
});

describe("shouldShowDashboardSkeleton — userTenants gate (active tenant present)", () => {
	it("tenant-scoped + userTenants-loading → true", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "success",
				userTenantsPhase: "loading",
				hasActiveTenant: true,
			}),
		).toBe(true);
	});

	it("tenant-scoped + userTenants-idle → true", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "success",
				userTenantsPhase: "idle",
				hasActiveTenant: true,
			}),
		).toBe(true);
	});

	it("tenant-scoped + userTenants-invalidated → true", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "success",
				userTenantsPhase: "invalidated",
				hasActiveTenant: true,
			}),
		).toBe(true);
	});

	it("tenant-scoped + userTenants-success → false", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "success",
				userTenantsPhase: "success",
				hasActiveTenant: true,
			}),
		).toBe(false);
	});

	it("tenant-scoped + userTenants-error → false (error surfaced separately by the layout)", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "success",
				userTenantsPhase: "error",
				hasActiveTenant: true,
			}),
		).toBe(false);
	});
});

describe("shouldShowDashboardSkeleton — no active tenant (global routes)", () => {
	it("regression guard: no-active-tenant + userTenants-idle → false (accept-invite bug)", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "success",
				userTenantsPhase: "idle",
				hasActiveTenant: false,
			}),
		).toBe(false);
	});

	it("no-active-tenant + userTenants-loading → false", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "success",
				userTenantsPhase: "loading",
				hasActiveTenant: false,
			}),
		).toBe(false);
	});

	it("no-active-tenant + userTenants-invalidated → false", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "success",
				userTenantsPhase: "invalidated",
				hasActiveTenant: false,
			}),
		).toBe(false);
	});

	it("no-active-tenant + userTenants-success → false", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "success",
				userTenantsPhase: "success",
				hasActiveTenant: false,
			}),
		).toBe(false);
	});
});

describe("shouldShowDashboardSkeleton — happy path", () => {
	it("all-success-with-tenant → false", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "success",
				userTenantsPhase: "success",
				hasActiveTenant: true,
			}),
		).toBe(false);
	});
});

describe("shouldShowDashboardSkeleton — undefined inputs", () => {
	it("configStatus undefined → falls through to userTenants gate (with tenant, success) → false", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: undefined,
				userTenantsPhase: "success",
				hasActiveTenant: true,
			}),
		).toBe(false);
	});

	it("configStatus undefined + userTenants-idle + with-tenant → true (userTenants gate still active)", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: undefined,
				userTenantsPhase: "idle",
				hasActiveTenant: true,
			}),
		).toBe(true);
	});

	it("userTenantsPhase undefined + with-tenant + config-success → false (no gate triggers)", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: "success",
				userTenantsPhase: undefined,
				hasActiveTenant: true,
			}),
		).toBe(false);
	});

	it("both undefined + no tenant → false (nothing to gate on)", () => {
		expect(
			shouldShowDashboardSkeleton({
				configStatus: undefined,
				userTenantsPhase: undefined,
				hasActiveTenant: false,
			}),
		).toBe(false);
	});
});
