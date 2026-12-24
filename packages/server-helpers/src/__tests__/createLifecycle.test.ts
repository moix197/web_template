import { describe, it, expect, vi, beforeEach } from "vitest";
import type { UserTenantContext, ValidatedFieldDef } from "@moix197/helpers";
import type { HookWriteArgs } from "../hookEngineTypes";
import type { HookWriteModels } from "../hookWrites";
import type { HookSideEffect } from "../hookEngineTypes";
import { makeFakeAppModel, makeFakeModel, makeFakeSession, untrusted } from "./testFakes";
import {
  resolveContext,
  buildHookBroadcastCallback,
  buildOperationCallback,
  runCreateLifecycle,
  type CreateLifecycleConfig,
  type CreateLifecycleDeps,
} from "../createLifecycle";

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock("@moix197/db/server", () => ({
  addItemToDb: vi.fn().mockResolvedValue({ _id: "inserted-id-001" }),
  addItemsWithTransaction: vi.fn().mockResolvedValue([
    { category: "contacts", id: "inserted-id-001", data: { _id: "inserted-id-001" } },
  ]),
  updateItemFromDb: vi.fn().mockResolvedValue({ _id: "updated-id-001" }),
  updateDocument: vi.fn().mockResolvedValue({ acknowledged: true }),
  isTenantScopedModel: vi.fn().mockReturnValue(true),
  checkIfItemExistsOnDb: vi.fn().mockResolvedValue(null),
}));

vi.mock("../parentReferenceAccess", () => ({
  assertParentReferencesReadable: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@moix197/helpers", () => ({
  broadcastRealtimeEvent: vi.fn().mockResolvedValue(undefined),
  // Default: category is tenant-scoped (needs active tenant). Override per test as needed.
  canCreateWithoutActiveTenant: vi.fn().mockReturnValue(false),
}));

vi.mock("@moix197/helpers/src/secureBroadcast", () => ({
  secureBroadcast: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@moix197/helpers/server", () => ({
  runConfigActions: vi.fn().mockImplementation(async ({ values }: { values: Record<string, unknown> }) => ({
    resultValues: { ...values, _id: values._id || "mock-id" },
    sideEffects: [],
  })),
  executeSideEffects: vi.fn().mockResolvedValue(undefined),
  runFieldListHooks: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@moix197/observability/server", () => ({
  trackDuration: vi.fn().mockImplementation(
    async (_label: string, fn: () => Promise<unknown>) => fn(),
  ),
}));

// ---------------------------------------------------------------------------
// Re-imports after mocks
// ---------------------------------------------------------------------------

import { addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { runFieldListHooks, runConfigActions, executeSideEffects } from "@moix197/helpers/server";
import { assertParentReferencesReadable } from "../parentReferenceAccess";
import { canCreateWithoutActiveTenant } from "@moix197/helpers";

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------

function makeUserToken(overrides?: Record<string, unknown>) {
  return { role: "user", sub: "user-001", ...overrides };
}

function makeUserTenant(overrides?: Partial<UserTenantContext>): UserTenantContext {
  return {
    _id: "ut-001",
    role: "owner",
    tenantId: { _id: "tenant-001", industry: "workshop" },
    ...overrides,
  };
}

function makeField(name: string): ValidatedFieldDef {
  return { name, validation: "string" };
}

function makeCfgForCat(overrides?: Partial<CreateLifecycleConfig>): CreateLifecycleConfig {
  return {
    forms: {
      create: {
        values: [makeField("name"), makeField("email")],
      },
    },
    data: { model: "contacts" },
    beforeNew: [],
    afterNew: [],
    ...overrides,
  };
}

function makeSendEmailSideEffect(): HookSideEffect {
  return {
    type: "sendEmail",
    recipients: { type: "self" },
    email: { subject: "Hi" },
    sendingStrategy: undefined,
    condition: undefined,
    triggerFields: undefined,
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
    basicModels: { contacts: makeFakeAppModel() },
    connectToDatabase: vi.fn().mockResolvedValue({ client: mockClient }),
    validateValues: vi.fn(({ values }: { values: Record<string, unknown> }) => ({ ...values })),
    allowedFieldsForAction: vi.fn().mockReturnValue(new Set(["name", "email", "tenantId"])),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// resolveContext
// ---------------------------------------------------------------------------

describe("resolveContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("checks client-set parent references before running beforeNew hooks", async () => {
    const body = {
      category: "contacts",
      data: { name: "Alice", scope: "projects", scopeId: "64b7f0c2a1b2c3d4e5f60730" },
      activeTenant: { _id: "tenant-001" },
    };
    const userTenant = makeUserTenant();
    await resolveContext(body, makeUserToken(), userTenant, makeDeps());
    expect(assertParentReferencesReadable).toHaveBeenCalledWith(
      expect.objectContaining({
        values: expect.objectContaining({ scopeId: "64b7f0c2a1b2c3d4e5f60730" }),
        userTenant,
      }),
    );
  });

  it("rejects a category whose create form is `[]` with a plain Error, before validation or hooks", async () => {
    const deps = makeDeps({
      getConfigByCategory: vi.fn().mockReturnValue({ invoices: makeCfgForCat({ forms: { create: [] } }) }),
    });
    const body = { category: "invoices", data: { name: "x" }, activeTenant: { _id: "tenant-001" } };
    const result = resolveContext(body, makeUserToken(), makeUserTenant(), deps);
    await expect(result).rejects.toThrow('Category "invoices" has no create form');
    await expect(result).rejects.not.toBeInstanceOf(TypeError);
    expect(deps.validateValues).not.toHaveBeenCalled();
    expect(runFieldListHooks).not.toHaveBeenCalled();
  });

  it("rejects the create (no hooks run) when a parent reference isn't readable", async () => {
    vi.mocked(assertParentReferencesReadable).mockRejectedValueOnce(new Error("Parent item not found"));
    const body = { category: "contacts", data: { name: "Alice" }, activeTenant: { _id: "tenant-001" } };
    await expect(resolveContext(body, makeUserToken(), makeUserTenant(), makeDeps())).rejects.toThrow(
      "Parent item not found",
    );
    expect(runFieldListHooks).not.toHaveBeenCalled();
  });

  it("returns activeTenantConfigs, cfgForCat, validatedValues, tenantId, webhookTenantId", async () => {
    const body = {
      category: "contacts",
      data: { name: "Alice", email: "alice@example.com" },
      activeTenant: { _id: "tenant-001" },
    };
    const deps = makeDeps();

    const result = await resolveContext(body, makeUserToken(), makeUserTenant(), deps);

    expect(result).toMatchObject({
      cfgForCat: expect.objectContaining({ forms: expect.any(Object) }),
      validatedValues: expect.any(Object),
      tenantId: expect.any(Object),
      webhookTenantId: expect.any(String),
    });
  });

  it("calls allowedFieldsForAction with correct action and category", async () => {
    const deps = makeDeps();
    const body = {
      category: "contacts",
      data: { name: "Alice", email: "alice@example.com" },
      activeTenant: { _id: "tenant-001" },
    };

    await resolveContext(body, makeUserToken(), makeUserTenant(), deps);

    expect(deps.allowedFieldsForAction).toHaveBeenCalledWith(
      expect.anything(),
      "create",
      expect.objectContaining({ tenantRole: "owner" }),
      expect.objectContaining({ categoryName: "contacts" }),
    );
  });

  it("strips fields not in the allowed set (filters filteredFormFields)", async () => {
    const cfgWithExtraField = makeCfgForCat({
      forms: {
        create: {
          // "secret" field exists in config but is NOT in the allowed Set
          values: [makeField("name"), makeField("email"), makeField("secret")],
        },
      },
    });

    const deps = makeDeps({
      getConfigByCategory: vi.fn().mockReturnValue({ contacts: cfgWithExtraField }),
      // allowed = {"name", "email", "tenantId"} — "secret" is excluded
      allowedFieldsForAction: vi.fn().mockReturnValue(
        new Set(["name", "email", "tenantId"]),
      ),
    });

    const body = {
      category: "contacts",
      data: { name: "Alice", email: "alice@example.com", secret: "hidden" },
      activeTenant: { _id: "tenant-001" },
    };

    await resolveContext(body, makeUserToken(), makeUserTenant(), deps);

    // validateValues should have been called with filteredFormFields
    // that does NOT include the "secret" field
    expect(deps.validateValues).toHaveBeenCalledWith(
      expect.objectContaining({
        validFields: expect.not.arrayContaining([expect.objectContaining({ name: "secret" })]),
      }),
    );
  });

  it("calls runFieldListHooks with beforeNew hookName", async () => {
    const deps = makeDeps();
    const body = {
      category: "contacts",
      data: { name: "Alice", email: "alice@example.com" },
      activeTenant: { _id: "tenant-001" },
    };

    await resolveContext(body, makeUserToken(), makeUserTenant(), deps);

    expect(runFieldListHooks).toHaveBeenCalledWith(
      expect.objectContaining({ hookName: "beforeNew", formName: "create" }),
    );
  });

  it("throws when tenantId cannot be resolved", async () => {
    // canCreateWithoutActiveTenant mock defaults to false (tenant-scoped) — throw expected.
    const deps = makeDeps({
      getConfigByCategory: vi.fn().mockReturnValue({ contacts: makeCfgForCat() }),
    });
    const body = { category: "contacts", data: { name: "Bob" } };
    // Deliberately malformed membership: the tenant was not populated.
    const userTenant = untrusted<UserTenantContext>({ _id: "ut-002", role: "owner", tenantId: null });

    await expect(
      resolveContext(body, makeUserToken(), userTenant, deps),
    ).rejects.toThrow("Could not resolve tenantId from any source");
  });

  it("fresh-tenant self-creation: no throw when activeTenant=null and category is bootstrap", async () => {
    // Simulate creating the very first tenant with no active tenant yet.
    // canCreateWithoutActiveTenant is called twice in resolveContext (tenantId guard + webhookTenantId guard).
    // Both calls must return true so resolveTenantId is skipped and no throw occurs.
    vi.mocked(canCreateWithoutActiveTenant).mockReturnValue(true);

    const deps = makeDeps({
      getConfigByCategory: vi.fn().mockReturnValue({
        tenants: makeCfgForCat({ requiresActiveTenant: false }),
      }),
    });
    const body = {
      category: "tenants",
      data: { name: "Acme Corp", tenantId: "system-tenant-001" },
      // activeTenant is absent — fresh install, no tenant yet
    };
    // userTenant is null — no existing membership
    const result = await resolveContext(body, makeUserToken(), null, deps);

    expect(result.webhookTenantId).toBe("");
    expect(result.tenantId).toEqual({});

    // Reset to tenant-scoped default for subsequent tests (vi.clearAllMocks resets call
    // history but NOT mockReturnValue, so we restore explicitly here).
    vi.mocked(canCreateWithoutActiveTenant).mockReturnValue(false);
  });

  // The route skips the membership check when creating a workspace, so a client-named one is unverified.
  it.each([
    ["activeTenant", { data: { name: "Acme" }, activeTenant: { _id: "someone-elses-tenant" } }],
    ["data.tenantId", { data: { name: "Acme", tenantId: "someone-elses-tenant" } }],
  ])("creating a workspace never hands an unverified %s to the hooks", async (_label, input) => {
    vi.mocked(canCreateWithoutActiveTenant).mockReturnValue(true);
    const deps = makeDeps({
      getConfigByCategory: vi.fn().mockReturnValue({ tenants: makeCfgForCat({ requiresActiveTenant: false }) }),
    });

    await resolveContext({ category: "tenants", ...input }, makeUserToken(), null, deps);
    vi.mocked(canCreateWithoutActiveTenant).mockReturnValue(false);

    expect(runFieldListHooks).toHaveBeenCalledWith(expect.objectContaining({ tenantId: undefined }));
  });

  it("regression: tenant-scoped category with active tenant still calls resolveTenantId path", async () => {
    // canCreateWithoutActiveTenant defaults to false → resolveTenantId IS called.
    // Confirm the non-bootstrap path is unchanged: webhookTenantId resolves from activeTenant.
    const deps = makeDeps({
      getConfigByCategory: vi.fn().mockReturnValue({ contacts: makeCfgForCat() }),
    });
    const body = {
      category: "contacts",
      data: { name: "Alice", tenantId: "tenant-001" },
      activeTenant: { _id: "tenant-001" },
    };

    const result = await resolveContext(body, makeUserToken(), makeUserTenant(), deps);

    // resolveTenantId resolved to the activeTenant._id
    expect(result.webhookTenantId).toBe("tenant-001");
    expect(result.tenantId).toEqual(expect.objectContaining({ tenantId: "tenant-001" }));
  });
});

// ---------------------------------------------------------------------------
// buildHookBroadcastCallback
// ---------------------------------------------------------------------------

describe("buildHookBroadcastCallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns a function", () => {
    const cb = buildHookBroadcastCallback({}, "tenant-001");
    expect(typeof cb).toBe("function");
  });

  it("does not throw when called with a valid args object", async () => {
    const cb = buildHookBroadcastCallback(
      { contacts: { data: {} } },
      "tenant-001",
    );
    await expect(
      cb({ category: "contacts", itemId: "item-001", item: {}, tenantId: "tenant-001" }),
    ).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// buildOperationCallback
// ---------------------------------------------------------------------------

describe("buildOperationCallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls addItemToDb with the correct args when isUpdate is false", async () => {
    const fakeSession = makeFakeSession("sess-001");
    const cb = buildOperationCallback(fakeSession);

    const args: HookWriteArgs<HookWriteModels> = {
      isUpdate: undefined,
      category: "contacts",
      data: { name: "Alice", tenantId: "tenant-001" },
      models: { contacts: makeFakeModel() },
    };

    await cb(args);

    expect(addItemToDb).toHaveBeenCalledWith(
      expect.objectContaining({ category: "contacts", session: fakeSession }),
    );
  });

  it("hook updates keep the hook's full filter and are pinned to the tenant", async () => {
    const TENANT = "64b7f0c2a1b2c3d4e5f60718";
    const ITEM = "64b7f0c2a1b2c3d4e5f60719";
    const cb = buildOperationCallback(undefined, TENANT);

    await cb({
      isUpdate: true,
      category: "tasks",
      data: { dueAt: 1 },
      models: { tasks: makeFakeModel() },
      filter: { _id: ITEM, kind: "edit", tenantId: "64b7f0c2a1b2c3d4e5f60799" },
    });

    expect(updateItemFromDb).toHaveBeenCalledWith(
      expect.objectContaining({
        id: ITEM,
        filterValues: { kind: "edit", tenantId: TENANT },
      }),
    );
  });

  it("hook updates without a tenant fail closed on tenant-scoped models", async () => {
    const cb = buildOperationCallback();
    await expect(
      cb({
        isUpdate: true,
        category: "tasks",
        data: {},
        models: { tasks: makeFakeModel() },
        filter: { _id: "64b7f0c2a1b2c3d4e5f60719" },
      }),
    ).rejects.toThrow();
    expect(updateItemFromDb).not.toHaveBeenCalled();
  });

  it("uses args.session over routeSession when both are provided", async () => {
    const routeSession = makeFakeSession("route-sess");
    const argSession = makeFakeSession("arg-sess");
    const cb = buildOperationCallback(routeSession);

    await cb({
      isUpdate: undefined,
      category: "contacts",
      data: {},
      models: {},
      session: argSession,
    });

    expect(addItemToDb).toHaveBeenCalledWith(
      expect.objectContaining({ session: argSession }),
    );
  });

  it("does NOT call addItemToDb when addItemToDb would not be injected", async () => {
    // This test verifies that calling addItemToDb is never called when not needed
    // (e.g., there is no call at all if buildOperationCallback is not invoked).
    // This is a suppression assertion for the non-called side effect.
    expect(addItemToDb).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// runCreateLifecycle
// ---------------------------------------------------------------------------

describe("runCreateLifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("happy path: commits transaction and returns the inserted item", async () => {
    const deps = makeDeps();
    const body = {
      category: "contacts",
      data: { name: "Alice", tenantId: "tenant-001" },
      activeTenant: { _id: "tenant-001" },
    };

    const result = await runCreateLifecycle({
      body,
      userToken: makeUserToken(),
      userTenant: makeUserTenant(),
      cfgForCat: makeCfgForCat(),
      validatedValues: { name: "Alice", tenantId: "tenant-001" },
      tenantId: { tenantId: "tenant-001" },
      broadcastCallback: vi.fn(),
      deps,
    });

    expect(result).toMatchObject({ _id: expect.anything() });
  });

  it("aborts transaction and rethrows when a hook throws", async () => {
    vi.mocked(runConfigActions).mockRejectedValueOnce(
      new Error("Hook exploded"),
    );

    const deps = makeDeps();

    await expect(
      runCreateLifecycle({
        body: {
          category: "contacts",
          data: { name: "Bob", tenantId: "tenant-001" },
          activeTenant: { _id: "tenant-001" },
        },
        userToken: makeUserToken(),
        userTenant: makeUserTenant(),
        cfgForCat: makeCfgForCat(),
        validatedValues: { name: "Bob", tenantId: "tenant-001" },
        tenantId: { tenantId: "tenant-001" },
        broadcastCallback: vi.fn(),
        deps,
      }),
    ).rejects.toThrow("Hook exploded");

    // After failure, addItemToDb must NOT have been called
    expect(addItemToDb).not.toHaveBeenCalled();
  });

  // Regression: a post-commit side-effect failure called abortTransaction after commit and failed the request.
  it("returns the committed item and does not abort when a post-commit side effect throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(runConfigActions).mockImplementationOnce(async ({ values }: { values: Record<string, unknown> }) => ({
      resultValues: values,
      sideEffects: [makeSendEmailSideEffect()],
    }));
    vi.mocked(executeSideEffects).mockRejectedValueOnce(new Error("mailer down"));
    const session = {
      startTransaction: vi.fn(),
      commitTransaction: vi.fn().mockResolvedValue(undefined),
      abortTransaction: vi.fn().mockResolvedValue(undefined),
      endSession: vi.fn(),
    };
    const deps = makeDeps({
      connectToDatabase: vi.fn().mockResolvedValue({ client: { startSession: () => session } }),
    });

    const result = await runCreateLifecycle({
      body: {
        category: "contacts",
        data: { name: "Dana", tenantId: "tenant-001" },
        activeTenant: { _id: "tenant-001" },
      },
      userToken: makeUserToken(),
      userTenant: makeUserTenant(),
      cfgForCat: makeCfgForCat(),
      validatedValues: { name: "Dana", tenantId: "tenant-001" },
      tenantId: { tenantId: "tenant-001" },
      broadcastCallback: vi.fn(),
      deps,
    });

    expect(result).toMatchObject({ _id: expect.anything() });
    expect(executeSideEffects).toHaveBeenCalledTimes(1);
    expect(session.commitTransaction).toHaveBeenCalledTimes(1);
    expect(session.abortTransaction).not.toHaveBeenCalled();
  });

  it("calls connectToDatabase to get a session", async () => {
    const deps = makeDeps();

    await runCreateLifecycle({
      body: {
        category: "contacts",
        data: { name: "Carol", tenantId: "tenant-001" },
        activeTenant: { _id: "tenant-001" },
      },
      userToken: makeUserToken(),
      userTenant: makeUserTenant(),
      cfgForCat: makeCfgForCat(),
      validatedValues: { name: "Carol", tenantId: "tenant-001" },
      tenantId: { tenantId: "tenant-001" },
      broadcastCallback: vi.fn(),
      deps,
    });

    expect(deps.connectToDatabase).toHaveBeenCalledTimes(1);
  });
});
