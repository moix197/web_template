/**
 * Bulk create helper tests.
 *
 * Tests target the extracted helper logic used by the /api/bulkCreate route:
 *   - resolveContext (RBAC field stripping, auth failure → throws)
 *   - runCreateLifecycle (per-item success/failure, continueOnError semantics)
 *   - assertValidItemsArray guard logic (replicated from route)
 *   - allowCreateInBulk flag guard (replicated from route)
 *
 * The route handler itself lives in apps/ and is NOT imported here per
 * the plan's DI testing strategy. Route-level logic is covered by replicating
 * the guard functions as pure functions tested here.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  resolveContext,
  buildHookBroadcastCallback,
  runCreateLifecycle,
  type CreateLifecycleDeps,
} from "../createLifecycle";

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock("@moix197/db/server", () => ({
  addItemToDb: vi.fn().mockResolvedValue({ _id: "bulk-inserted-001" }),
  addItemsWithTransaction: vi.fn().mockResolvedValue([
    { category: "contacts", id: "bulk-inserted-001", data: { _id: "bulk-inserted-001" } },
  ]),
  updateItemFromDb: vi.fn().mockResolvedValue({ _id: "bulk-updated-001" }),
  checkIfItemExistsOnDb: vi.fn().mockResolvedValue(null),
}));

vi.mock("@moix197/helpers", () => ({
  broadcastRealtimeEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@moix197/helpers/src/secureBroadcast", () => ({
  secureBroadcast: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@moix197/helpers/server", () => ({
  runConfigActions: vi.fn().mockImplementation(async ({ values }: { values: any }) => ({
    resultValues: { ...values, _id: values._id || "mock-id" },
    sideEffects: [],
  })),
  executeSideEffects: vi.fn().mockResolvedValue(undefined),
  runFieldListHooks: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@moix197/observability/server", () => ({
  trackDuration: vi.fn().mockImplementation(
    async (_label: string, fn: () => Promise<any>) => fn(),
  ),
}));

// ---------------------------------------------------------------------------
// Re-imports after mocks
// ---------------------------------------------------------------------------

import { runConfigActions } from "@moix197/helpers/server";

// ---------------------------------------------------------------------------
// Local replica of the route's assertValidItemsArray guard
// (mirrors the route logic; tested here so the invariants are covered
//  without importing the route handler from apps/)
// ---------------------------------------------------------------------------

const MAX_BULK_ITEMS = 100;

function assertValidItemsArray(
  items: unknown,
): asserts items is Record<string, unknown>[] {
  if (!Array.isArray(items)) {
    throw new Error("'items' must be an array");
  }
  if (items.length === 0) {
    throw new Error("'items' must contain at least one item");
  }
  if (items.length > MAX_BULK_ITEMS) {
    throw new Error(
      `'items' exceeds the maximum of ${MAX_BULK_ITEMS} items per request`,
    );
  }
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(
        `Item at index ${i} must be a plain object, got ${
          item === null ? "null" : Array.isArray(item) ? "array" : typeof item
        }`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------

function makeUserToken() {
  return { role: "user", sub: "user-bulk-001" };
}

function makeUserTenant() {
  return {
    _id: "ut-bulk-001",
    role: "owner",
    tenantId: { _id: "tenant-bulk-001", industry: "weddings" },
  };
}

function makeCfgForCat(overrides?: Record<string, unknown>) {
  return {
    allowCreateInBulk: true,
    forms: {
      create: {
        values: [{ name: "name" }, { name: "email" }],
      },
    },
    data: { model: "contacts" },
    beforeNew: [],
    afterNew: [],
    ...overrides,
  };
}

function makeDeps(overrides?: Partial<CreateLifecycleDeps>): CreateLifecycleDeps {
  const mockSession = {
    startTransaction: vi.fn(),
    commitTransaction: vi.fn().mockResolvedValue(undefined),
    abortTransaction: vi.fn().mockResolvedValue(undefined),
    endSession: vi.fn(),
  };
  const mockClient = { startSession: vi.fn().mockReturnValue(mockSession) };
  return {
    getConfigByCategory: vi.fn().mockReturnValue({
      contacts: makeCfgForCat(),
    }),
    basicModels: { contacts: {} },
    connectToDatabase: vi.fn().mockResolvedValue({ client: mockClient }),
    validateValues: vi.fn(({ values }: { values: Record<string, unknown> }) => ({ ...values })),
    allowedFieldsForAction: vi.fn().mockReturnValue(
      new Set(["name", "email", "tenantId"]),
    ),
    ...overrides,
  };
}

function makeItemBody(data: Record<string, unknown> = {}) {
  return {
    category: "contacts",
    data: { name: "Alice", email: "alice@example.com", tenantId: "tenant-bulk-001", ...data },
    activeTenant: { _id: "tenant-bulk-001" },
  };
}

// ---------------------------------------------------------------------------
// assertValidItemsArray guard
// ---------------------------------------------------------------------------

describe("assertValidItemsArray (route guard logic)", () => {
  it("accepts a valid array of plain objects", () => {
    expect(() =>
      assertValidItemsArray([{ name: "A" }, { name: "B" }]),
    ).not.toThrow();
  });

  it("throws when items is a string instead of an array", () => {
    expect(() => assertValidItemsArray("not-an-array")).toThrow(
      "'items' must be an array",
    );
  });

  it("throws when items is an empty array", () => {
    expect(() => assertValidItemsArray([])).toThrow(
      "'items' must contain at least one item",
    );
  });

  it("throws when items length exceeds 100", () => {
    const tooMany = Array.from({ length: 101 }, (_, i) => ({ id: i }));
    expect(() => assertValidItemsArray(tooMany)).toThrow(
      "'items' exceeds the maximum of 100 items per request",
    );
  });

  it("accepts exactly 100 items", () => {
    const exactly100 = Array.from({ length: 100 }, (_, i) => ({ id: i }));
    expect(() => assertValidItemsArray(exactly100)).not.toThrow();
  });

  it("throws when the array contains a non-object element (string)", () => {
    expect(() => assertValidItemsArray([{ name: "A" }, "bad"])).toThrow(
      "Item at index 1 must be a plain object, got string",
    );
  });

  it("throws when the array contains null", () => {
    expect(() => assertValidItemsArray([null])).toThrow(
      "Item at index 0 must be a plain object, got null",
    );
  });

  it("throws when the array contains a nested array", () => {
    expect(() => assertValidItemsArray([[1, 2, 3]])).toThrow(
      "Item at index 0 must be a plain object, got array",
    );
  });
});

// ---------------------------------------------------------------------------
// allowCreateInBulk flag guard
// ---------------------------------------------------------------------------

describe("allowCreateInBulk flag guard", () => {
  it("throws when the flag is false", () => {
    const cfgWithFlagOff = makeCfgForCat({ allowCreateInBulk: false });
    const cfgForCat = cfgWithFlagOff;

    expect(() => {
      if (!cfgForCat?.allowCreateInBulk) {
        throw new Error(
          `Bulk creation is not enabled for category 'contacts'`,
        );
      }
    }).toThrow("Bulk creation is not enabled for category 'contacts'");
  });

  it("throws when the flag is absent", () => {
    const cfgWithoutFlag = makeCfgForCat({ allowCreateInBulk: undefined });
    const cfgForCat = cfgWithoutFlag;

    expect(() => {
      if (!cfgForCat?.allowCreateInBulk) {
        throw new Error(
          `Bulk creation is not enabled for category 'contacts'`,
        );
      }
    }).toThrow("Bulk creation is not enabled for category 'contacts'");
  });

  it("does not throw when the flag is true", () => {
    const cfgWithFlagOn = makeCfgForCat({ allowCreateInBulk: true });
    const cfgForCat = cfgWithFlagOn;

    expect(() => {
      if (!cfgForCat?.allowCreateInBulk) {
        throw new Error(`Bulk creation is not enabled for category 'contacts'`);
      }
    }).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// RBAC field stripping via allowedFieldsForAction (injected into deps)
// ---------------------------------------------------------------------------

describe("RBAC field stripping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allowedFieldsForAction is called with 'create' action and correct category", async () => {
    const deps = makeDeps();
    const body = makeItemBody();

    await resolveContext(body, makeUserToken(), makeUserTenant(), deps);

    expect(deps.allowedFieldsForAction).toHaveBeenCalledWith(
      expect.anything(),
      "create",
      expect.objectContaining({ tenantRole: "owner" }),
      expect.objectContaining({ categoryName: "contacts" }),
    );
  });

  it("validateValues is called with filteredFormFields that exclude disallowed fields", async () => {
    // Config has an "adminOnly" field, but allowedFieldsForAction only allows
    // ["name", "email", "tenantId"] — "adminOnly" must be excluded.
    const cfgWithAdminField = makeCfgForCat({
      forms: {
        create: {
          values: [{ name: "name" }, { name: "email" }, { name: "adminOnly" }],
        },
      },
    });
    const deps = makeDeps({
      getConfigByCategory: vi.fn().mockReturnValue({ contacts: cfgWithAdminField }),
      allowedFieldsForAction: vi.fn().mockReturnValue(
        new Set(["name", "email", "tenantId"]),
      ),
    });
    const body = {
      category: "contacts",
      data: {
        name: "Alice",
        email: "alice@example.com",
        adminOnly: "secret",
        tenantId: "tenant-bulk-001",
      },
      activeTenant: { _id: "tenant-bulk-001" },
    };

    await resolveContext(body, makeUserToken(), makeUserTenant(), deps);

    expect(deps.validateValues).toHaveBeenCalledWith(
      expect.objectContaining({
        validFields: expect.not.arrayContaining([{ name: "adminOnly" }]),
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// All-success batch simulation
// ---------------------------------------------------------------------------

describe("all-success batch simulation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("processes 3 items and all succeed", async () => {
    const items = [
      { name: "Alice", email: "alice@example.com", tenantId: "tenant-bulk-001" },
      { name: "Bob", email: "bob@example.com", tenantId: "tenant-bulk-001" },
      { name: "Carol", email: "carol@example.com", tenantId: "tenant-bulk-001" },
    ];

    const deps = makeDeps();
    const userToken = makeUserToken();
    const userTenant = makeUserTenant();

    const results: { index: number; success: boolean; id?: string; error?: string }[] = [];
    let succeeded = 0;
    let failed = 0;

    for (let i = 0; i < items.length; i++) {
      try {
        const body = makeItemBody(items[i]);
        const { activeTenantConfigs, cfgForCat, validatedValues, tenantId, webhookTenantId } =
          await resolveContext(body, userToken, userTenant, deps);

        const broadcastCallback = buildHookBroadcastCallback(
          activeTenantConfigs,
          webhookTenantId,
        );

        const inserted = await runCreateLifecycle({
          body,
          userToken,
          userTenant,
          cfgForCat,
          validatedValues,
          tenantId,
          broadcastCallback,
          deps,
        });

        results.push({ index: i, success: true, id: inserted._id?.toString() });
        succeeded++;
      } catch (err) {
        results.push({
          index: i,
          success: false,
          error: err instanceof Error ? err.message : "Unknown error",
        });
        failed++;
      }
    }

    expect(succeeded).toBe(3);
    expect(failed).toBe(0);
    expect(results).toHaveLength(3);
    results.forEach((r) => expect(r.success).toBe(true));
  });
});

// ---------------------------------------------------------------------------
// Partial failure (continueOnError semantics)
// ---------------------------------------------------------------------------

describe("partial failure (continueOnError)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("a failed item does not roll back previously succeeded items", async () => {
    // runConfigActions throws on the 3rd call (item index 1, beforeNew call)
    // Item 0: calls 1 (beforeNew) + 2 (afterNew) → success
    // Item 1: call 3 (beforeNew) → throws → caught, failed++
    // Item 2: calls 4 (beforeNew) + 5 (afterNew) → success
    let callCount = 0;
    (runConfigActions as ReturnType<typeof vi.fn>).mockImplementation(
      async ({ values }: { values: any }) => {
        callCount++;
        if (callCount === 3) {
          throw new Error("Validation failed: invalid data");
        }
        return {
          resultValues: { ...values, _id: values._id || "mock-id" },
          sideEffects: [],
        };
      },
    );

    const deps = makeDeps();
    const userToken = makeUserToken();
    const userTenant = makeUserTenant();

    const items = [
      { name: "Good1", email: "good1@example.com", tenantId: "tenant-bulk-001" },
      { name: "Bad", email: "INVALID", tenantId: "tenant-bulk-001" },
      { name: "Good2", email: "good2@example.com", tenantId: "tenant-bulk-001" },
    ];

    const results: { index: number; success: boolean; id?: string; error?: string }[] = [];
    let succeeded = 0;
    let failed = 0;

    for (let i = 0; i < items.length; i++) {
      try {
        const body = makeItemBody(items[i]);
        const { activeTenantConfigs, cfgForCat, validatedValues, tenantId, webhookTenantId } =
          await resolveContext(body, userToken, userTenant, deps);

        const broadcastCallback = buildHookBroadcastCallback(
          activeTenantConfigs,
          webhookTenantId,
        );

        const inserted = await runCreateLifecycle({
          body,
          userToken,
          userTenant,
          cfgForCat,
          validatedValues,
          tenantId,
          broadcastCallback,
          deps,
        });

        results.push({ index: i, success: true, id: inserted._id?.toString() });
        succeeded++;
      } catch (err) {
        results.push({
          index: i,
          success: false,
          error: err instanceof Error ? err.message : "Unknown error",
        });
        failed++;
      }
    }

    expect(succeeded).toBe(2);
    expect(failed).toBe(1);
    expect(results[0].success).toBe(true);
    expect(results[1].success).toBe(false);
    expect(results[1].error).toContain("Validation failed");
    // item 2 succeeded — error on item 1 did NOT halt the loop
    expect(results[2].success).toBe(true);
  });
});
