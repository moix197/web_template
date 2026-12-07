/**
 * Structural types for the db layer.
 *
 * The CRUD helpers receive mongoose models through a registry keyed by model
 * name (`Models`). `DbModel` lists only the model methods this package calls,
 * so real mongoose models and small test fakes both satisfy it.
 *
 * Row types are caller-declared (`getDataFromDb<T>`, ...): like mongoose's own
 * `lean<T>()`, the db layer does not validate the stored shape.
 */
import type { ClientSession, PopulateOptions, SortOrder, UpdateWriteOpResult, mongo } from "mongoose";

export type { ClientSession };

/** A MongoDB filter document: field paths and query operators (`$and`, `$in`, ...). */
export type Filter = Record<string, unknown>;

/** A MongoDB update document: plain fields, or operators such as `$set` / `$inc`. */
export type UpdateSpec = Record<string, unknown>;

/** A stored document whose shape the caller does not know. */
export type DbDocument = Record<string, unknown>;

/**
 * Default row type of the public CRUD helpers when the caller passes no `T`.
 * Transitional: kept `any` so the existing untyped call sites (which read
 * fields straight off the rows) keep compiling. New code passes `T`
 * (e.g. `getDataFromDb<InvoiceDoc>(...)`); once every caller does, this
 * becomes `DbDocument`.
 */
export type UntypedRow = any;

/**
 * What the public helpers accept for `models` (or one model) from callers.
 * Transitional: several dependency-injection wrappers declare the registry
 * as `unknown` / `Record<string, unknown>` (queue `JobHistoryModels`,
 * observability `ActivityDbRequest`, server-helpers `ParentReadArgs` /
 * `HookUpdateArgs` / `documentReferenceHelpers`, ...) and pass these helpers
 * where such a parameter is expected. The helpers assign it to `Models<...>`
 * right away and are typed from there on. Becomes `Models<...>` once those
 * declarations use the db types.
 */
export type UntypedModels = any;

export type SortSpec = Record<string, SortOrder>;

export type PopulateSpec = string | string[] | PopulateOptions | Array<PopulateOptions | string>;

export type UpdateResult = UpdateWriteOpResult;
export type DeleteResult = mongo.DeleteResult;

/** Chainable `find` / `findOne` query; `lean<R>()` resolves to plain rows. */
interface DbQueryChain<Q> {
    sort(sort: SortSpec): Q;
    select(fields: string): Q;
    populate(populate: PopulateSpec): Q;
    skip(count: number): Q;
    limit(count: number): Q;
    session(session: ClientSession | null): Q;
}

export interface DbFindQuery extends DbQueryChain<DbFindQuery> {
    lean<R>(): PromiseLike<R>;
}

/** Awaited directly (without `lean()`), it resolves to the hydrated document or null. */
export interface DbFindOneQuery extends DbQueryChain<DbFindOneQuery>, PromiseLike<unknown> {
    lean<R>(): PromiseLike<R | null>;
}

/** A write query that can be awaited directly or bound to a transaction session. */
export interface DbSessionQuery<R> extends PromiseLike<R> {
    session(session: ClientSession | null): PromiseLike<R>;
}

export interface ToObjectFlags {
    getters: boolean;
    virtuals: boolean;
    versionKey: boolean;
}

/** A hydrated (unsaved or saved) mongoose document. */
export interface DbHydratedDocument {
    _id?: unknown;
    save(options?: { session?: ClientSession | null }): PromiseLike<DbHydratedDocument | null | undefined>;
    toObject<R>(options: ToObjectFlags): R;
}

/** A model class: `new model(values)` builds an unsaved document. */
export type InsertModel = new (values?: object) => DbHydratedDocument;

export interface WriteOptions {
    session?: ClientSession | null;
    runValidators?: boolean;
}

export interface FindOneAndUpdateOptions {
    new?: boolean;
    upsert?: boolean;
    runValidators?: boolean;
    setDefaultsOnInsert?: boolean;
}

/** The mongoose model surface the db layer uses. */
export interface DbModel {
    new (values?: object): DbHydratedDocument;
    find(filter: Filter): DbFindQuery;
    findOne(filter: Filter): DbFindOneQuery;
    findOneAndUpdate<R>(filter: Filter, update: UpdateSpec, options: FindOneAndUpdateOptions): PromiseLike<R | null>;
    updateOne(filter: Filter, update: UpdateSpec, options?: WriteOptions | null): PromiseLike<UpdateResult>;
    updateMany(filter: Filter, update: UpdateSpec, options?: WriteOptions | null): PromiseLike<UpdateResult>;
    deleteOne(filter?: Filter): DbSessionQuery<DeleteResult>;
    deleteMany(filter?: Filter): DbSessionQuery<DeleteResult>;
    schema?: { path(path: string): unknown };
}

/** Model registry keyed by model name (e.g. `basicModels`). `M` narrows to the methods a helper calls. */
export type Models<M = DbModel> = Readonly<Record<string, M>>;

declare module "mongoose" {
    interface Connection {
        /** The native driver client (set by `mongoose.connect`; same value as `getClient()`). */
        readonly client: mongo.MongoClient;
    }
}
