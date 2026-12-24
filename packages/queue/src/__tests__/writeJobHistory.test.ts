import { describe, it, expect, vi, beforeEach } from "vitest";
import { writeJobHistory, type WriteJobHistoryParams, type WriteJobHistoryDeps } from "../writeJobHistory";
import type { ForwardedModel } from "@moix197/helpers";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeParams(overrides?: Partial<WriteJobHistoryParams>): WriteJobHistoryParams {
    return {
        jobId: "job-123",
        queueName: "email",
        status: "completed",
        tenantId: "tenant-abc",
        durationMs: 150,
        requestId: undefined,
        error: undefined,
        jobData: { tenantId: "tenant-abc", category: "contacts" },
        returnValue: { success: true },
        ...overrides,
    };
}

function unexpected(method: string): never {
    throw new Error(`unexpected model.${method}() call`);
}

/** A registry model placeholder (the db functions are mocked, so it is never called). */
function makeForwardedModel(): ForwardedModel {
    return class {
        save = () => unexpected("save");
        toObject = () => unexpected("toObject");
        static find = () => unexpected("find");
        static findOne = () => unexpected("findOne");
    };
}

function makeDeps(overrides?: Partial<WriteJobHistoryDeps>): WriteJobHistoryDeps {
    return {
        getDataFromDb: vi.fn().mockResolvedValue([]),
        addItemToDb: vi.fn().mockResolvedValue({ _id: "new-record" }),
        circuitBreaker: {
            execute: vi.fn().mockImplementation(async (fn: () => Promise<void>) => {
                await fn();
            }),
        },
        validateValues: vi.fn().mockImplementation(({ values }) => values),
        models: {
            queueJobHistory: makeForwardedModel(),
        },
        configs: {
            queueJobHistory: {
                forms: {
                    create: {
                        values: [
                            { name: "tenantId", validation: "text" },
                            { name: "jobId", validation: "text" },
                            { name: "queueName", validation: "text" },
                            { name: "status", validation: "text" },
                            { name: "durationMs", validation: "text" },
                            { name: "error", validation: "text" },
                            { name: "requestId", validation: "text" },
                            { name: "jobData", validation: "text" },
                            { name: "returnValue", validation: "text" },
                            { name: "completedAt", validation: "text" },
                        ],
                    },
                },
            },
        },
        ...overrides,
    };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("writeJobHistory", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it("writes a record on happy path", async () => {
        const deps = makeDeps();
        const params = makeParams();

        await writeJobHistory(params, deps);

        // Should check for existing record (idempotency)
        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "queueJobHistory",
                models: deps.models,
                data: { jobId: "job-123", status: "completed" },
            }),
        );

        // Should validate values before writing
        expect(deps.validateValues).toHaveBeenCalledWith(
            expect.objectContaining({
                configs: deps.configs,
                category: "queueJobHistory",
                valueType: "create",
            }),
        );

        // Should write via circuit breaker
        expect(deps.circuitBreaker.execute).toHaveBeenCalledTimes(1);

        // Should call addItemToDb
        expect(deps.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "queueJobHistory",
                models: deps.models,
            }),
        );
    });

    it("skips duplicate record (same jobId + status) — array result", async () => {
        const deps = makeDeps({
            getDataFromDb: vi.fn().mockResolvedValue([{ _id: "existing", jobId: "job-123", status: "completed" }]),
        });
        const params = makeParams();

        await writeJobHistory(params, deps);

        // Should NOT call addItemToDb
        expect(deps.addItemToDb).not.toHaveBeenCalled();
        expect(deps.circuitBreaker.execute).not.toHaveBeenCalled();
    });

    it("skips duplicate record (same jobId + status) — single document result", async () => {
        const deps = makeDeps({
            getDataFromDb: vi.fn().mockResolvedValue({ _id: "existing", jobId: "job-123", status: "completed" }),
        });
        const params = makeParams();

        await writeJobHistory(params, deps);

        // Should NOT call addItemToDb
        expect(deps.addItemToDb).not.toHaveBeenCalled();
        expect(deps.circuitBreaker.execute).not.toHaveBeenCalled();
    });

    it("proceeds when getDataFromDb returns null (no duplicate)", async () => {
        const deps = makeDeps({
            getDataFromDb: vi.fn().mockResolvedValue(null),
        });
        const params = makeParams();

        await writeJobHistory(params, deps);

        // Should proceed to write
        expect(deps.addItemToDb).toHaveBeenCalled();
    });

    it("strips PII from jobData via sanitizeObject", async () => {
        const deps = makeDeps();
        const params = makeParams({
            jobData: {
                tenantId: "tenant-abc",
                email: "user@example.com",
                phone: "+1234567890",
                name: "Test Job",
            },
        });

        await writeJobHistory(params, deps);

        // The validateValues mock returns the values as-is, but we can verify
        // sanitizeObject was applied by checking that addItemToDb was called
        // and the data went through the circuit breaker
        expect(deps.addItemToDb).toHaveBeenCalled();

        // Inspect the values passed to validateValues — jobData should be sanitized
        const validateCall = vi.mocked(deps.validateValues).mock.calls[0]![0];
        // sanitizeObject replaces PII keys with "[REDACTED]"; non-PII keys are preserved
        expect(validateCall.values.jobData).toEqual(
            expect.objectContaining({
                email: "[REDACTED]",
                phone: "[REDACTED]",
                name: "Test Job",
            }),
        );
    });

    it("redacts email job secrets (recipient, magic link, invite URL, body) from jobData", async () => {
        const deps = makeDeps();
        await writeJobHistory(
            makeParams({
                jobData: {
                    jobType: "verification",
                    to: "user@example.com",
                    magicLink: "https://app/verify?token=SECRET_MARKER",
                    approveUrl: "https://app/invite?code=SECRET_MARKER",
                    html: "<a href='SECRET_MARKER'>x</a>",
                },
            }),
            deps,
        );

        const stored = vi.mocked(deps.validateValues).mock.calls[0]![0].values.jobData;
        expect(JSON.stringify(stored)).not.toContain("SECRET_MARKER");
        expect(JSON.stringify(stored)).not.toContain("user@example.com");
        expect(stored).toEqual(expect.objectContaining({ jobType: "verification" }));
    });

    it("truncates error to 500 chars", async () => {
        const longError = "x".repeat(1000);
        const deps = makeDeps();
        const params = makeParams({ error: longError });

        await writeJobHistory(params, deps);

        const validateCall = vi.mocked(deps.validateValues).mock.calls[0]![0];
        expect(validateCall.values.error).toHaveLength(500);
    });

    it("does not write when circuit breaker is open", async () => {
        const deps = makeDeps({
            circuitBreaker: {
                execute: vi.fn().mockRejectedValue(new Error("Circuit breaker is open")),
            },
        });
        const params = makeParams();

        // Should not throw
        await expect(writeJobHistory(params, deps)).resolves.toBeUndefined();

        // addItemToDb should NOT have been called (circuit breaker rejected)
        expect(deps.addItemToDb).not.toHaveBeenCalled();
    });

    it("catches and logs error when addItemToDb throws (does not propagate)", async () => {
        const logWarnSpy = vi.spyOn(
            await import("@moix197/observability/server").then((m) => m.logger),
            "warn",
        );
        const deps = makeDeps({
            circuitBreaker: {
                execute: vi.fn().mockImplementation(async (fn: () => Promise<void>) => {
                    await fn();
                }),
            },
            addItemToDb: vi.fn().mockRejectedValue(new Error("DB write failed")),
        });
        const params = makeParams();

        // Should not throw
        await expect(writeJobHistory(params, deps)).resolves.toBeUndefined();

        // Should have logged a warning
        expect(logWarnSpy).toHaveBeenCalledWith(
            "[QueueJobHistory] Failed to write record",
            expect.objectContaining({
                jobId: "job-123",
                status: "completed",
            }),
        );

        logWarnSpy.mockRestore();
    });

    it("captures requestId from params", async () => {
        const deps = makeDeps();
        const params = makeParams({ requestId: "req-uuid-123" });

        await writeJobHistory(params, deps);

        const validateCall = vi.mocked(deps.validateValues).mock.calls[0]![0];
        expect(validateCall.values.requestId).toBe("req-uuid-123");
    });

    it("omits requestId when not provided", async () => {
        const deps = makeDeps();
        const params = makeParams({ requestId: undefined });

        await writeJobHistory(params, deps);

        const validateCall = vi.mocked(deps.validateValues).mock.calls[0]![0];
        expect(validateCall.values).not.toHaveProperty("requestId");
    });

    it("skips write when models are not available", async () => {
        const deps = makeDeps({ models: {} });
        const params = makeParams();

        await writeJobHistory(params, deps);

        expect(deps.getDataFromDb).not.toHaveBeenCalled();
        expect(deps.addItemToDb).not.toHaveBeenCalled();
    });

    it("skips write when models.queueJobHistory is missing", async () => {
        const deps = makeDeps({ models: { otherModel: makeForwardedModel() } });
        const params = makeParams();

        await writeJobHistory(params, deps);

        expect(deps.getDataFromDb).not.toHaveBeenCalled();
        expect(deps.addItemToDb).not.toHaveBeenCalled();
    });
});
