import { vi, type Mock } from "vitest";
import {
    isRecord,
    type AddItemToDb,
    type DbInsertQuery,
    type DbReadQuery,
    type GetDataFromDb,
} from "../documents";

type ReadRows = (query: DbReadQuery) => Promise<unknown[]>;
type InsertRow = (query: DbInsertQuery) => Promise<unknown>;

/** A `getDataFromDb` mock: typed calls, rows resolved by the test. */
export type GetDataFromDbMock = Mock<ReadRows> & GetDataFromDb;

/** An `addItemToDb` mock: typed calls, created row resolved by the test. */
export type AddItemToDbMock = Mock<InsertRow> & AddItemToDb;

/*
 * `GetDataFromDb` / `AddItemToDb` are generic over the document type each
 * caller reads, and the real db layer returns untyped lean rows. Test rows
 * are fixtures shaped like those documents, so the mocks hand them back as
 * the caller's document type, exactly like the real implementation does.
 */

/** `getDataFromDb` mock, optionally backed by an in-memory row source. */
export function mockGetDataFromDb(rowsFor?: ReadRows): GetDataFromDbMock {
    return (rowsFor ? vi.fn<ReadRows>(rowsFor) : vi.fn<ReadRows>()) as GetDataFromDbMock;
}

/**
 * For tests that script reads as a fixed sequence of older rows (no stored
 * provider id): answers the reads that look for a stored id, and the backfill's
 * session read, with "none", and hands every other read to `mock`.
 */
export function withoutStoredProviderIds(mock: (query: never) => unknown): GetDataFromDb {
    const read = async (query: DbReadQuery) => {
        const { data } = query;
        const isBackfillSessionRead = data?.targetModel === "Subscription" && !!data.providerSessionId && !data.targetId;
        if (data && ("providerSubscription.id" in data || isBackfillSessionRead)) return [];
        return mock(query as never);
    };
    return read as GetDataFromDb;
}

/** `addItemToDb` mock, optionally with an implementation. */
export function mockAddItemToDb(insert?: InsertRow): AddItemToDbMock {
    return (insert ? vi.fn<InsertRow>(insert) : vi.fn<InsertRow>()) as AddItemToDbMock;
}

/** Overrides for a fixture shaped like `TDoc` (extra non-schema keys allowed). */
export type FixtureOverrides<TDoc> = Partial<TDoc> & Record<string, unknown>;

/** The `category` of a recorded db-call argument (undefined when absent). */
export function categoryOf(args: unknown): unknown {
    return isRecord(args) ? args.category : undefined;
}

/** Recorded calls that are not the webhook dedup claim (`webhookEvents`). */
export function businessCalls(mock: { mock: { calls: unknown[][] } }): unknown[][] {
    return mock.mock.calls.filter(([args]) => categoryOf(args) !== "webhookEvents");
}
