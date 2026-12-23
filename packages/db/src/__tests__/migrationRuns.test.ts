/**
 * Migration runner (DI model mock, no DB): id validation, failure handling,
 * held/completed rows after a lost claim, and the one-read status summary.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { getMigrationsStatus, runPendingMigrations, type Migration } from "../../utils/migrationRuns";

const TENANT_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";

function duplicateKeyError() {
    return Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
}

function makeRunModel() {
    return {
        findOneAndUpdate: vi.fn<(filter: object, update: object, options: object) => Promise<unknown>>(async () => null),
        updateOne: vi.fn<(filter: object, update: object) => Promise<unknown>>(async () => ({})),
        findOne: vi.fn<(filter: object) => Promise<unknown>>(async () => null),
        find: vi.fn<(filter: object) => Promise<readonly unknown[]>>(async () => []),
    };
}

function makeMigration(id: string, up: () => Promise<void> = async () => undefined) {
    return { id, up: vi.fn(up) } satisfies Migration;
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("runPendingMigrations: id validation", () => {
    it("duplicate ids throw and the model is NOT called", async () => {
        const runModel = makeRunModel();
        const migrations = [makeMigration("2026-01-01-a"), makeMigration("2026-01-01-a")];

        await expect(runPendingMigrations({ tenantId: TENANT_ID, migrations, runModel })).rejects.toThrow(
            "duplicate migration id 2026-01-01-a",
        );
        expect(runModel.findOneAndUpdate).not.toHaveBeenCalled();
        expect(migrations[0]!.up).not.toHaveBeenCalled();
    });

    it("an empty id throws and the model is NOT called", async () => {
        const runModel = makeRunModel();

        await expect(
            runPendingMigrations({ tenantId: TENANT_ID, migrations: [makeMigration(" ")], runModel }),
        ).rejects.toThrow("non-empty id");
        expect(runModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("an empty registry does nothing", async () => {
        const runModel = makeRunModel();
        await runPendingMigrations({ tenantId: TENANT_ID, migrations: [], runModel });
        expect(runModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
});

describe("runPendingMigrations: claims and failures", () => {
    it("claims with the failed-or-expired filter and a lease, runs up, marks completed", async () => {
        const runModel = makeRunModel();
        const m1 = makeMigration("2026-01-01-a");

        await runPendingMigrations({ tenantId: TENANT_ID, migrations: [m1], runModel, now: () => 1_000, leaseMs: 500 });

        const [filter, update, options] = runModel.findOneAndUpdate.mock.calls[0]!;
        expect(filter).toEqual(
            expect.objectContaining({
                migrationId: "2026-01-01-a",
                $or: [{ status: "failed" }, { status: "running", leaseUntil: { $lt: new Date(1_000) } }],
            }),
        );
        expect(String(readTenant(filter))).toBe(TENANT_ID);
        expect(update).toEqual({ $set: { status: "running", leaseUntil: new Date(1_500) } });
        expect(options).toEqual(expect.objectContaining({ upsert: true }));
        expect(m1.up).toHaveBeenCalledTimes(1);
        expect(runModel.updateOne).toHaveBeenCalledWith(
            expect.objectContaining({ migrationId: "2026-01-01-a" }),
            expect.objectContaining({ $set: { status: "completed", completedAt: new Date(1_000) } }),
        );
    });

    it("up throws → row failed with the truncated message, error rethrown, later up NOT called", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const runModel = makeRunModel();
        const m1 = makeMigration("2026-01-01-a", async () => {
            throw new Error("x".repeat(600));
        });
        const m2 = makeMigration("2026-01-02-b");

        await expect(runPendingMigrations({ tenantId: TENANT_ID, migrations: [m1, m2], runModel })).rejects.toThrow("xxx");

        expect(runModel.updateOne).toHaveBeenCalledTimes(1);
        expect(runModel.updateOne).toHaveBeenCalledWith(
            expect.objectContaining({ migrationId: "2026-01-01-a" }),
            { $set: { status: "failed", error: "x".repeat(500) } },
        );
        expect(m2.up).not.toHaveBeenCalled();
        expect(runModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
    });

    it("a lost claim on a completed row moves on to the next migration", async () => {
        const runModel = makeRunModel();
        runModel.findOneAndUpdate.mockRejectedValueOnce(duplicateKeyError());
        runModel.findOne.mockResolvedValueOnce({ status: "completed" });
        const m1 = makeMigration("2026-01-01-a");
        const m2 = makeMigration("2026-01-02-b");

        await runPendingMigrations({ tenantId: TENANT_ID, migrations: [m1, m2], runModel });

        expect(m1.up).not.toHaveBeenCalled();
        expect(m2.up).toHaveBeenCalledTimes(1);
    });

    it("a lost claim on a held row stops without error; later up NOT called", async () => {
        vi.spyOn(console, "info").mockImplementation(() => undefined);
        const runModel = makeRunModel();
        runModel.findOneAndUpdate.mockRejectedValueOnce(duplicateKeyError());
        runModel.findOne.mockResolvedValueOnce({ status: "running", leaseUntil: new Date(Date.now() + 60_000) });
        const m1 = makeMigration("2026-01-01-a");
        const m2 = makeMigration("2026-01-02-b");

        await runPendingMigrations({ tenantId: TENANT_ID, migrations: [m1, m2], runModel });

        expect(m1.up).not.toHaveBeenCalled();
        expect(m2.up).not.toHaveBeenCalled();
        expect(runModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
    });

    it("a non-duplicate claim error is rethrown and up NOT called", async () => {
        const runModel = makeRunModel();
        runModel.findOneAndUpdate.mockRejectedValueOnce(new Error("network"));
        const m1 = makeMigration("2026-01-01-a");

        await expect(runPendingMigrations({ tenantId: TENANT_ID, migrations: [m1], runModel })).rejects.toThrow("network");
        expect(m1.up).not.toHaveBeenCalled();
    });
});

describe("getMigrationsStatus", () => {
    const migrations = [makeMigration("2026-01-01-a"), makeMigration("2026-01-02-b")];

    it("ok when every migration completed (one read)", async () => {
        const runModel = makeRunModel();
        runModel.find.mockResolvedValue([
            { migrationId: "2026-01-01-a", status: "completed" },
            { migrationId: "2026-01-02-b", status: "completed" },
        ]);

        await expect(getMigrationsStatus({ tenantId: TENANT_ID, migrations, runModel })).resolves.toEqual({ status: "ok" });
        expect(runModel.find).toHaveBeenCalledTimes(1);
        expect(runModel.find).toHaveBeenCalledWith(
            expect.objectContaining({ migrationId: { $in: ["2026-01-01-a", "2026-01-02-b"] } }),
        );
    });

    it("pending with the first id that has no completed row", async () => {
        const runModel = makeRunModel();
        runModel.find.mockResolvedValue([{ migrationId: "2026-01-01-a", status: "completed" }]);

        await expect(getMigrationsStatus({ tenantId: TENANT_ID, migrations, runModel })).resolves.toEqual({
            status: "pending",
            id: "2026-01-02-b",
        });
    });

    it("failed with the id of the failed row", async () => {
        const runModel = makeRunModel();
        runModel.find.mockResolvedValue([{ migrationId: "2026-01-01-a", status: "failed" }]);

        await expect(getMigrationsStatus({ tenantId: TENANT_ID, migrations, runModel })).resolves.toEqual({
            status: "failed",
            id: "2026-01-01-a",
        });
    });

    it("an empty registry is ok without reading", async () => {
        const runModel = makeRunModel();
        await expect(getMigrationsStatus({ tenantId: TENANT_ID, migrations: [], runModel })).resolves.toEqual({ status: "ok" });
        expect(runModel.find).not.toHaveBeenCalled();
    });
});

function readTenant(filter: object): unknown {
    return (filter as { tenantId?: unknown }).tenantId;
}
