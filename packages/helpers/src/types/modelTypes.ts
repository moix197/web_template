/**
 * Structural slices of the Mongoose model API that helpers call. Declared
 * here (no mongoose import) so `@moix197/helpers` stays browser-safe; a real
 * Mongoose model (e.g. an entry of the app's `basicModels`) satisfies them.
 */
import type { DataRecord, IdLike, MongoFilter } from "./dataTypes";

/** A thenable `find` result that can also project distinct values. */
export interface DistinctableQuery<TResult> extends PromiseLike<TResult> {
    distinct(field: string): PromiseLike<unknown[]>;
}

/**
 * Chainable query modifiers `@moix197/db`'s read helpers call, declared
 * without mongoose: `sort` takes mongoose's `SortOrder` values; `populate` /
 * `session` arguments are only forwarded, so any value db passes is accepted.
 */
interface QueryModifiers<Q> {
    sort(sort: Record<string, 1 | -1 | "asc" | "ascending" | "desc" | "descending">): Q;
    select(fields: string): Q;
    populate(populate: unknown): Q;
    skip(count: number): Q;
    limit(count: number): Q;
    session(session: unknown): Q;
}

/** A `find()` query as db's list reads use it: modifiers, then `lean()`. */
export interface LeanFindQuery extends QueryModifiers<LeanFindQuery> {
    lean<R>(): PromiseLike<R>;
}

/**
 * A `findOne()` query as db's single-document lookup uses it: modifiers, then
 * `lean()` (awaited directly it resolves to the hydrated document or null).
 */
export interface LeanFindOneQuery extends QueryModifiers<LeanFindOneQuery>, PromiseLike<unknown> {
    lean<R>(): PromiseLike<R | null>;
}

/** An unsaved document built by `new Model(values)` (db's insert helper). */
export interface SavableDocument {
    _id?: unknown;
    save(options?: { session?: unknown }): PromiseLike<SavableDocument | null | undefined>;
    toObject<R>(options: { getters: boolean; virtuals: boolean; versionKey: boolean }): R;
}

/** The model surface `@moix197/db`'s read and insert helpers call. */
export interface ForwardedModel {
    new (values?: object): SavableDocument;
    find(filter: MongoFilter): LeanFindQuery;
    findOne(filter: MongoFilter): LeanFindOneQuery;
}

/**
 * Model registry (`basicModels`) for packages that only forward it to
 * injected `@moix197/db` reads / inserts (`getDataFromDb`, `addItemToDb`,
 * `checkIfItemExistsOnDb`) and cannot depend on `@moix197/db`: assignable
 * to db's `Models<ReadModel>` / `Models<InsertModel>`.
 */
export type ForwardedModels = Readonly<Record<string, ForwardedModel>>;

/**
 * A config-driven document as read from its model: only `_id` is known here;
 * the other fields depend on the category config. No index signature, so a
 * real mongoose document (whose fields are named, not indexed) satisfies it.
 */
export type ConfigDocument = {
    _id: IdLike;
};

/** The Mongoose model methods helpers rely on, typed by returned document. */
export interface CategoryModel<TDoc extends ConfigDocument = ConfigDocument> {
    find(filter: MongoFilter): DistinctableQuery<TDoc[]>;
    /** Awaited directly: the document or null (`PromiseLike` last, so `await` resolves to it). */
    findOne(filter: MongoFilter): LeanFindOneQuery & PromiseLike<TDoc | null>;
    /** Mongoose casts the id (string, ObjectId, ...). */
    findById(id: unknown): PromiseLike<TDoc | null>;
    distinct(field: string, filter?: MongoFilter): PromiseLike<unknown[]>;
    deleteOne(filter: MongoFilter): PromiseLike<unknown>;
    deleteMany(filter: MongoFilter): PromiseLike<unknown>;
    create(doc: DataRecord): PromiseLike<unknown>;
}

export type MembershipUserDisplay = { name?: string; email?: string };

/** A stored `memberships` document (Mongoose doc: mutable, with `save`). */
export type MembershipDocument = ConfigDocument & {
    scope: string;
    scopeId: IdLike;
    userTenantId: IdLike;
    tenantId: IdLike;
    direct: boolean;
    taskCount: number;
    userDisplay?: MembershipUserDisplay;
    role?: string;
    save(): PromiseLike<unknown>;
};

/** Fields of a new membership record. */
export type NewMembershipRecord = {
    scope: string;
    scopeId: IdLike;
    userTenantId: IdLike;
    tenantId: IdLike;
    direct: boolean;
    taskCount: number;
    userDisplay?: MembershipUserDisplay;
    role?: string;
};

/** `memberships` model: queried, and constructed for new records. */
export interface MembershipModel extends CategoryModel<MembershipDocument> {
    new (doc: NewMembershipRecord): MembershipDocument;
}

/** A stored `relationships` document (edge between two items). */
export type RelationshipDocument = ConfigDocument & {
    tenantId: IdLike;
    from: { kind: string; id: IdLike };
    to: { kind: string; id: IdLike };
    rel: string;
};

/**
 * Model registry as passed by callers (`basicModels`): category name ->
 * model. `memberships` is typed by its known schema.
 */
export interface ModelRegistry {
    memberships?: MembershipModel;
    relationships?: CategoryModel<RelationshipDocument>;
    [category: string]: CategoryModel | undefined;
}
