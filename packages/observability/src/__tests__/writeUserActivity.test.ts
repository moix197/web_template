import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeForwardedModel } from "./forwardedModelFake";
import {
    writeUserActivity,
    type WriteUserActivityParams,
    type WriteUserActivityDeps,
} from "../middleware/writeUserActivity";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeParams(
    overrides?: Partial<WriteUserActivityParams>,
): WriteUserActivityParams {
    return {
        requestId: "req-abc-123",
        tenantId: "tenant-abc",
        userTenantId: "ut-xyz",
        userId: "user-001",
        category: "contacts",
        action: "create",
        durationMs: 42,
        metadata: undefined,
        ...overrides,
    };
}

function makeDeps(
    overrides?: Partial<WriteUserActivityDeps>,
): WriteUserActivityDeps {
    return {
        getDataFromDb: vi.fn().mockResolvedValue([]),
        addItemToDb: vi.fn().mockResolvedValue({ _id: "new-record" }),
        circuitBreaker: {
            execute: vi
                .fn()
                .mockImplementation(async (fn: () => Promise<void>) => {
                    await fn();
                }),
        },
        validateValues: vi
            .fn()
            .mockImplementation(({ values }) => values),
        models: {
            userActivity: makeForwardedModel(),
        },
        configs: {
            userActivity: {
                forms: {
                    create: {
                        values: [
                            { name: "tenantId", validation: "text" },
                            { name: "category", validation: "text" },
                            { name: "action", validation: "text" },
                            { name: "source", validation: "text" },
                            { name: "userId", validation: "text" },
                            { name: "userTenantId", validation: "text" },
                            { name: "requestId", validation: "text" },
                            { name: "durationMs", validation: "text" },
                            { name: "metadata", validation: "text" },
                            { name: "recordedAt", validation: "text" },
                        ],
                    },
                },
            },
        },
        ...overrides,
    };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("writeUserActivity", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it("writes a record on happy path", async () => {
        const deps = makeDeps();
        const params = makeParams();

        await writeUserActivity(params, deps);

        // Should check for existing record (idempotency)
        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "userActivity",
                models: deps.models,
                data: {
                    requestId: "req-abc-123",
                    category: "contacts",
                    action: "create",
                },
            }),
        );

        // Should validate values before writing
        expect(deps.validateValues).toHaveBeenCalledWith(
            expect.objectContaining({
                configs: deps.configs,
                category: "userActivity",
            }),
        );

        // Should write via circuit breaker
        expect(deps.circuitBreaker.execute).toHaveBeenCalled();
        expect(deps.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "userActivity",
                models: deps.models,
            }),
        );
    });

    it("skips duplicate when requestId+category+action already exists", async () => {
        const deps = makeDeps({
            getDataFromDb: vi
                .fn()
                .mockResolvedValue([{ _id: "existing-record" }]),
        });
        const params = makeParams();

        await writeUserActivity(params, deps);

        // Should NOT write
        expect(deps.addItemToDb).not.toHaveBeenCalled();
        expect(deps.circuitBreaker.execute).not.toHaveBeenCalled();
    });

    // Regression: `POST /api/create {category:"tenants"}` has no tenant yet, so
    // the write always failed and five of them opened the shared breaker.
    it("writes nothing and leaves the breaker alone without a tenant", async () => {
        const deps = makeDeps();

        await writeUserActivity(makeParams({ tenantId: undefined, category: "tenants" }), deps);

        expect(deps.circuitBreaker.execute).not.toHaveBeenCalled();
        expect(deps.addItemToDb).not.toHaveBeenCalled();
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
    });

    it("skips idempotency check when requestId is undefined", async () => {
        const deps = makeDeps();
        const params = makeParams({ requestId: undefined });

        await writeUserActivity(params, deps);

        // Should NOT check for existing (no requestId to dedupe on)
        expect(deps.getDataFromDb).not.toHaveBeenCalled();

        // Should still write
        expect(deps.circuitBreaker.execute).toHaveBeenCalled();
        expect(deps.addItemToDb).toHaveBeenCalled();
    });

    it("uses params.source when provided", async () => {
        const deps = makeDeps();
        const params = makeParams({ source: "client" });

        await writeUserActivity(params, deps);

        const validateCall = vi.mocked(deps.validateValues).mock.calls[0]![0];
        expect(validateCall.values.source).toBe("client");
    });

    it("defaults source to 'server' when not provided", async () => {
        const deps = makeDeps();
        const params = makeParams({ source: undefined });

        await writeUserActivity(params, deps);

        const validateCall = vi.mocked(deps.validateValues).mock.calls[0]![0];
        expect(validateCall.values.source).toBe("server");
    });

    it("does not write when models are not available", async () => {
        const deps = makeDeps({ models: {} });
        const params = makeParams();

        await writeUserActivity(params, deps);

        expect(deps.getDataFromDb).not.toHaveBeenCalled();
        expect(deps.addItemToDb).not.toHaveBeenCalled();
    });

    it("does not write when circuit breaker is open", async () => {
        const cbError = new Error("Circuit open");
        const deps = makeDeps({
            circuitBreaker: {
                execute: vi.fn().mockRejectedValue(cbError),
            },
        });
        const params = makeParams();

        // Should not throw
        await expect(
            writeUserActivity(params, deps),
        ).resolves.toBeUndefined();

        // addItemToDb should NOT be called (circuit breaker rejected before fn ran)
        expect(deps.addItemToDb).not.toHaveBeenCalled();
    });

    it("swallows errors with warn log — never throws", async () => {
        const deps = makeDeps({
            getDataFromDb: vi
                .fn()
                .mockRejectedValue(new Error("DB connection failed")),
        });
        const params = makeParams();

        // Should not throw
        await expect(
            writeUserActivity(params, deps),
        ).resolves.toBeUndefined();

        // addItemToDb should NOT be called (errored before reaching write)
        expect(deps.addItemToDb).not.toHaveBeenCalled();
    });

    it("includes tenantId, userTenantId, and userId in the record", async () => {
        const deps = makeDeps();
        const params = makeParams({
            tenantId: "t-123",
            userTenantId: "ut-456",
            userId: "u-789",
        });

        await writeUserActivity(params, deps);

        const validateCall = vi.mocked(deps.validateValues).mock.calls[0]![0];
        expect(validateCall.values.tenantId).toBe("t-123");
        expect(validateCall.values.userTenantId).toBe("ut-456");
        expect(validateCall.values.userId).toBe("u-789");
    });

    it("handles nullable userTenantId gracefully", async () => {
        const deps = makeDeps();
        const params = makeParams({ userTenantId: undefined });

        await writeUserActivity(params, deps);

        const validateCall = vi.mocked(deps.validateValues).mock.calls[0]![0];
        // userTenantId should not be in the record when undefined
        expect(validateCall.values.userTenantId).toBeUndefined();
    });

    it("uses correct idempotency check pattern — Array.isArray with length check", async () => {
        // Non-array truthy result (single document)
        const deps = makeDeps({
            getDataFromDb: vi.fn().mockResolvedValue({ _id: "single-doc" }),
        });
        const params = makeParams();

        await writeUserActivity(params, deps);

        // hasExisting = existing != null → true → skip
        expect(deps.addItemToDb).not.toHaveBeenCalled();
    });

    it("proceeds when getDataFromDb returns empty array", async () => {
        const deps = makeDeps({
            getDataFromDb: vi.fn().mockResolvedValue([]),
        });
        const params = makeParams();

        await writeUserActivity(params, deps);

        // hasExisting = [].length > 0 → false → proceed
        expect(deps.addItemToDb).toHaveBeenCalled();
    });

    it("proceeds when getDataFromDb returns null", async () => {
        const deps = makeDeps({
            getDataFromDb: vi.fn().mockResolvedValue(null),
        });
        const params = makeParams();

        await writeUserActivity(params, deps);

        // hasExisting = null != null → false → proceed
        expect(deps.addItemToDb).toHaveBeenCalled();
    });
});
