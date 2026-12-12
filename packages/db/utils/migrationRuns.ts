import { Types } from "mongoose";
import { isMigrationCompleted } from "@moix197/helpers/src/types/statusTypes";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { isDuplicateKeyError } from "./mongoErrors";
import type { Filter, FindOneAndUpdateOptions, UpdateSpec } from "./types";

/** One ordered, claimed-once database migration. `up` must be idempotent (see the app registry header). */
export interface Migration {
    id: string;
    up: () => Promise<void>;
}

/**
 * Minimal surface of the MigrationRun mongoose model
 * ({ tenantId, migrationId, status, leaseUntil, completedAt?, error? }, unique on tenantId+migrationId).
 */
export interface MigrationRunModel {
    findOneAndUpdate(filter: Filter, update: UpdateSpec, options: FindOneAndUpdateOptions): PromiseLike<unknown>;
    updateOne(filter: Filter, update: UpdateSpec): PromiseLike<unknown>;
    findOne(filter: Filter): PromiseLike<unknown>;
    find(filter: Filter): PromiseLike<readonly unknown[]>;
}

interface MigrationRunParams {
    tenantId: Types.ObjectId | string; // the system tenant id
    migrations: readonly Migration[];
    runModel: MigrationRunModel;
}

interface RunPendingMigrationsParams extends MigrationRunParams {
    now?: () => number;
    leaseMs?: number;
}

export type MigrationsStatus = { status: "ok" } | { status: "pending" | "failed"; id: string };

/** Longer than the 60 s serverless maxDuration, so a live run is never reclaimed. */
export const MIGRATION_LEASE_MS = 5 * 60_000;
const ERROR_MAX_LENGTH = 500;

function toObjectId(tenantId: Types.ObjectId | string): Types.ObjectId {
    return typeof tenantId === "string" ? new Types.ObjectId(tenantId) : tenantId;
}

/** Programming error guard: ids must be non-empty and unique. */
function assertValidMigrations(migrations: readonly Migration[]): void {
    const seen = new Set<string>();
    for (const { id } of migrations) {
        if (typeof id !== "string" || !id.trim()) throw new Error("[Migrations] every migration needs a non-empty id");
        if (seen.has(id)) throw new Error(`[Migrations] duplicate migration id ${id}`);
        seen.add(id);
    }
}

/** True when this call claimed the migration (fresh, failed, or expired lease). */
async function claimMigration(
    runModel: MigrationRunModel,
    key: { tenantId: Types.ObjectId; migrationId: string },
    now: number,
    leaseMs: number,
): Promise<boolean> {
    try {
        // Only a failed row or an expired lease matches; a missing row is inserted
        await runModel.findOneAndUpdate(
            { ...key, $or: [{ status: "failed" }, { status: "running", leaseUntil: { $lt: new Date(now) } }] },
            { $set: { status: "running", leaseUntil: new Date(now + leaseMs) } },
            { upsert: true, returnDocument: "before" },
        );
        return true;
    } catch (error) {
        // The row exists and is completed or held under a live lease
        if (isDuplicateKeyError(error)) return false;
        throw error;
    }
}

async function runClaimedMigration(
    runModel: MigrationRunModel,
    key: { tenantId: Types.ObjectId; migrationId: string },
    migration: Migration,
    now: () => number,
): Promise<void> {
    try {
        await migration.up();
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[Migrations] ${migration.id} failed: ${message}`);
        await runModel.updateOne(key, { $set: { status: "failed", error: message.slice(0, ERROR_MAX_LENGTH) } });
        throw error;
    }
    await runModel.updateOne(key, { $set: { status: "completed", completedAt: new Date(now()) }, $unset: { error: "" } });
}

/**
 * Runs the registry in order, each migration at most once per database across
 * instances (unique-index claim with a lease). Stops without error when a
 * migration is held by another instance, so later ones never run before it
 * completes. A failing `up` marks the row `failed` (reclaimed on the next
 * run) and rethrows. Uses no queue: independent of the queue driver.
 */
export async function runPendingMigrations({
    tenantId,
    migrations,
    runModel,
    now = Date.now,
    leaseMs = MIGRATION_LEASE_MS,
}: RunPendingMigrationsParams): Promise<void> {
    assertValidMigrations(migrations);
    const tenantObjectId = toObjectId(tenantId);
    for (const migration of migrations) {
        const key = { tenantId: tenantObjectId, migrationId: migration.id };
        if (await claimMigration(runModel, key, now(), leaseMs)) {
            await runClaimedMigration(runModel, key, migration, now);
            continue;
        }
        const row = await runModel.findOne(key);
        if (isMigrationCompleted(readProperty(row, "status"))) continue;
        console.info(`[Migrations] ${migration.id} is held by another instance; later migrations wait`);
        return;
    }
}

/** One read: `ok` when every registry migration completed, else the first one that has not, with its state. */
export async function getMigrationsStatus({ tenantId, migrations, runModel }: MigrationRunParams): Promise<MigrationsStatus> {
    if (migrations.length === 0) return { status: "ok" };
    const rows = await runModel.find({
        tenantId: toObjectId(tenantId),
        migrationId: { $in: migrations.map(({ id }) => id) },
    });
    const statusById = new Map(rows.map((row) => [readProperty(row, "migrationId"), readProperty(row, "status")]));
    const next = migrations.find(({ id }) => !isMigrationCompleted(statusById.get(id)));
    if (!next) return { status: "ok" };
    return { status: statusById.get(next.id) === "failed" ? "failed" : "pending", id: next.id };
}
