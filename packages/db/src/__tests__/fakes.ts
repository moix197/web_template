/**
 * Typed test doubles for the structural model surface in `utils/types.ts`.
 * Not a test file (vitest only collects `*.test.ts`).
 */
import { vi, type Mock } from "vitest";
import type {
    ClientSession,
    DbFindOneQuery,
    DbFindQuery,
    DbHydratedDocument,
    DbModel,
    DbSessionQuery,
    DeleteResult,
    Filter,
    PopulateSpec,
    SortSpec,
    UpdateResult,
} from "../../utils/types";
import type { ReadModel } from "../../server/crud";
import type { CategoryModel } from "@moix197/helpers/src/types/modelTypes";

export interface FakeFindQuery extends DbFindQuery {
    sort: Mock<(sort: SortSpec) => FakeFindQuery>;
    select: Mock<(fields: string) => FakeFindQuery>;
    populate: Mock<(populate: PopulateSpec) => FakeFindQuery>;
    skip: Mock<(count: number) => FakeFindQuery>;
    limit: Mock<(count: number) => FakeFindQuery>;
    session: Mock<(session: ClientSession | null) => FakeFindQuery>;
    /** Records `lean()` calls (`lean<R>()` itself is generic, so it cannot be a `vi.fn`). */
    leanCalls: Mock<() => void>;
}

/** A `find()` chain resolving `lean()` to `rows`. */
export function makeFindQuery(rows: readonly unknown[] = []): FakeFindQuery {
    const result: unknown = rows;
    const query: FakeFindQuery = {
        sort: vi.fn(() => query),
        select: vi.fn(() => query),
        populate: vi.fn(() => query),
        skip: vi.fn(() => query),
        limit: vi.fn(() => query),
        session: vi.fn(() => query),
        leanCalls: vi.fn(),
        lean<R>(): Promise<R> {
            query.leanCalls();
            // Like mongoose's lean<R>(), the fake does not check the row type.
            return Promise.resolve(result as R);
        },
    };
    return query;
}

export interface FakeFindOneQuery extends DbFindOneQuery {
    sort: Mock<(sort: SortSpec) => FakeFindOneQuery>;
    select: Mock<(fields: string) => FakeFindOneQuery>;
    populate: Mock<(populate: PopulateSpec) => FakeFindOneQuery>;
    skip: Mock<(count: number) => FakeFindOneQuery>;
    limit: Mock<(count: number) => FakeFindOneQuery>;
    session: Mock<(session: ClientSession | null) => FakeFindOneQuery>;
    leanCalls: Mock<() => void>;
}

/** A `findOne()` chain resolving to `doc`, through `lean()` or awaited directly. */
export function makeFindOneQuery(doc: unknown = null): FakeFindOneQuery {
    const promise = Promise.resolve(doc);
    const query: FakeFindOneQuery = {
        sort: vi.fn(() => query),
        select: vi.fn(() => query),
        populate: vi.fn(() => query),
        skip: vi.fn(() => query),
        limit: vi.fn(() => query),
        session: vi.fn(() => query),
        leanCalls: vi.fn(),
        lean<R>(): Promise<R | null> {
            query.leanCalls();
            // Like mongoose's lean<R>(), the fake does not check the row type.
            return Promise.resolve(doc as R | null);
        },
        then: (onFulfilled, onRejected) => promise.then(onFulfilled, onRejected),
    };
    return query;
}

/** A read model (`ReadModel`) whose `find` resolves to `rows`, plus that chain; `findOne` throws. */
export function makeFindModel(rows: readonly unknown[] = []) {
    const chain = makeFindQuery(rows);
    return {
        find: vi.fn<(filter: Filter) => FakeFindQuery>(() => chain),
        findOne: notStubbed("findOne"),
        chain,
    } satisfies ReadModel & { chain: FakeFindQuery };
}

/**
 * A `find`-only model that also fits the helpers `CategoryModel` view, as a
 * visibility-filtered read requires (`VisibilityReadModels`); only `find`
 * and its `lean()` chain are stubbed.
 */
export function makeVisibilityFindModel(rows: readonly unknown[] = []) {
    const chain = Object.assign(makeFindQuery(rows), {
        then: notStubbed("then"),
        distinct: notStubbed("distinct"),
    });
    return {
        find: vi.fn<(filter: Filter) => typeof chain>(() => chain),
        findOne: notStubbed("findOne"),
        findById: notStubbed("findById"),
        distinct: notStubbed("distinct"),
        deleteOne: notStubbed("deleteOne"),
        deleteMany: notStubbed("deleteMany"),
        create: notStubbed("create"),
        chain,
    } satisfies ReadModel & CategoryModel & { chain: FakeFindQuery };
}

export function makeUpdateResult(overrides: Partial<UpdateResult> = {}): UpdateResult {
    return {
        acknowledged: true,
        matchedCount: 1,
        modifiedCount: 1,
        upsertedCount: 0,
        upsertedId: null,
        ...overrides,
    };
}

export function makeDeleteResult(overrides: Partial<DeleteResult> = {}): DeleteResult {
    return { acknowledged: true, deletedCount: 1, ...overrides };
}

export interface FakeSessionQuery<R> extends DbSessionQuery<R> {
    session: Mock<(session: ClientSession | null) => Promise<R>>;
}

/** A write query resolving to `result`, awaited directly or through `.session()`. */
export function makeSessionQuery<R>(result: R): FakeSessionQuery<R> {
    const promise = Promise.resolve(result);
    return {
        then: (onFulfilled, onRejected) => promise.then(onFulfilled, onRejected),
        session: vi.fn(() => promise),
    };
}

type ModelStatics = Omit<DbModel, never>;

function notStubbed(name: string) {
    return (): never => {
        throw new Error(`fake model: ${name}() is not stubbed`);
    };
}

/** A full `DbModel` whose methods throw unless overridden; `new` builds an unsaved fake document. */
export function makeFakeModel(overrides: Partial<ModelStatics> = {}): DbModel {
    class FakeDocument implements DbHydratedDocument {
        save = notStubbed("save");
        toObject = notStubbed("toObject");
    }
    const statics: ModelStatics = {
        find: notStubbed("find"),
        findOne: notStubbed("findOne"),
        findOneAndUpdate: notStubbed("findOneAndUpdate"),
        updateOne: notStubbed("updateOne"),
        updateMany: notStubbed("updateMany"),
        deleteOne: notStubbed("deleteOne"),
        deleteMany: notStubbed("deleteMany"),
        ...overrides,
    };
    return Object.assign(FakeDocument, statics);
}

/**
 * A value as it arrives from an untrusted caller (parsed request body, DI
 * wrapper): the type system cannot vouch for it. Used to exercise runtime
 * guards with inputs their static types exclude.
 */
export function untrusted<T>(value: unknown): T {
    return value as T;
}
