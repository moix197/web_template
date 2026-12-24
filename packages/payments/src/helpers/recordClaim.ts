/**
 * A claim on one record: a field only one request can hold at a time, on any
 * number of app instances. Taken with a compare-and-set, so the database
 * decides. The holder of a claim that was never released (crash, timeout) is
 * replaced by a later request, never waited for.
 *
 * @package @moix197/payments
 */
import { randomUUID } from "crypto";
import { isRecord, type DbDate, type DbFilter, type GetDataFromDb, type ModelRegistry, type UpdateItemFromDb } from "../documents";

export interface RecordClaim {
    /** Names this holder: release and takeover match it. */
    token: string;
    claimedAt: DbDate;
}

export interface ClaimTarget {
    category: string;
    id: string;
    /** Schema field that holds the claim. */
    field: string;
    /** Must include the tenant; also what the record must still be to be claimed. */
    filter: DbFilter;
}

interface ClaimDeps {
    updateItemFromDb: UpdateItemFromDb;
    models: ModelRegistry;
}

export function newClaim(): RecordClaim {
    return { token: randomUUID(), claimedAt: new Date() };
}

function matched(write: unknown): boolean {
    return isRecord(write) && Number(write.matchedCount) > 0;
}

/** Puts `claim` on the record if `held` is still its holder (null: nobody). False when another request was first. */
export async function writeClaim(
    target: ClaimTarget,
    claim: RecordClaim,
    held: Pick<RecordClaim, "token"> | null | undefined,
    { updateItemFromDb, models }: ClaimDeps
): Promise<boolean> {
    const { category, id, field, filter } = target;
    return matched(await updateItemFromDb({
        category,
        id,
        data: {},
        customUpdateField: { $set: { [field]: claim } },
        filterValues: { ...filter, [`${field}.token`]: held?.token ?? null },
        models,
    }));
}

/** Removes `claim`; one that was taken over meanwhile is left alone. */
export async function releaseClaim(
    target: ClaimTarget,
    claim: Pick<RecordClaim, "token">,
    { updateItemFromDb, models }: ClaimDeps
): Promise<void> {
    const { category, id, field, filter } = target;
    await updateItemFromDb({
        category,
        id,
        data: {},
        customUpdateField: { $unset: { [field]: "" } },
        filterValues: { tenantId: filter.tenantId, [`${field}.token`]: claim.token },
        models,
    });
}

export function claimAgeMs(claim: RecordClaim): number {
    return Date.now() - new Date(claim.claimedAt).getTime();
}

/**
 * Runs `run` while holding the record's claim, for work of a few writes. A
 * claim older than `staleMs` belongs to a request that died and is taken over.
 * `done: false`: another request holds it (or the record no longer matches).
 */
export async function withClaim<T>(
    target: ClaimTarget,
    staleMs: number,
    deps: ClaimDeps & { getDataFromDb: GetDataFromDb },
    run: () => Promise<T>
): Promise<{ done: true; value: T } | { done: false }> {
    const claim = newClaim();
    const taken = (await writeClaim(target, claim, null, deps)) || (await takeOverStaleClaim(target, claim, staleMs, deps));
    if (!taken) return { done: false };
    try {
        return { done: true, value: await run() };
    } finally {
        // The work is done either way; an unreleased claim goes stale.
        await releaseClaim(target, claim, deps).catch((error: unknown) =>
            console.error(`[payments] Could not release ${target.field}`, error)
        );
    }
}

async function takeOverStaleClaim(
    target: ClaimTarget,
    claim: RecordClaim,
    staleMs: number,
    deps: ClaimDeps & { getDataFromDb: GetDataFromDb }
): Promise<boolean> {
    const rows = await deps.getDataFromDb<Record<string, unknown>>({
        category: target.category,
        data: { _id: target.id, ...target.filter },
        models: deps.models,
    });
    const held = rows?.[0]?.[target.field];
    if (!isRecord(held) || typeof held.token !== "string") return false;
    if (Date.now() - new Date(String(held.claimedAt)).getTime() < staleMs) return false;
    return writeClaim(target, claim, { token: held.token }, deps);
}
