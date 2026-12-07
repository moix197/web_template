import { describe, it, expect } from "vitest";
import { canCreateWithoutActiveTenant } from "../configHelpers/canCreateWithoutActiveTenant";

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------

function makeCfg(
  overrides?: { requiresActiveTenant?: boolean | null },
): { tenantId: string; requiresActiveTenant?: boolean | null } {
  return { tenantId: "tenant-001", ...overrides };
}

// ---------------------------------------------------------------------------
// canCreateWithoutActiveTenant — all 6 input shapes
// ---------------------------------------------------------------------------

describe("canCreateWithoutActiveTenant", () => {
  it("returns false for undefined cfg (needs tenant — safe default)", () => {
    expect(canCreateWithoutActiveTenant(undefined)).toBe(false);
  });

  it("returns false for null cfg (needs tenant — safe default)", () => {
    expect(canCreateWithoutActiveTenant(null)).toBe(false);
  });

  it("returns false for cfg without requiresActiveTenant key (absent = default)", () => {
    expect(canCreateWithoutActiveTenant(makeCfg())).toBe(false);
  });

  it("returns false for requiresActiveTenant: true (needs tenant)", () => {
    expect(canCreateWithoutActiveTenant(makeCfg({ requiresActiveTenant: true }))).toBe(false);
  });

  it("returns false for requiresActiveTenant: null (null !== false)", () => {
    // null is not === false, so the category still requires an active tenant
    expect(canCreateWithoutActiveTenant(makeCfg({ requiresActiveTenant: null }))).toBe(false);
  });

  it("returns true for requiresActiveTenant: false (bootstrap category)", () => {
    expect(canCreateWithoutActiveTenant(makeCfg({ requiresActiveTenant: false }))).toBe(true);
  });
});
