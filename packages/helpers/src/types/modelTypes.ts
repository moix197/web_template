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
 * A config-driven document as read from its model: `_id` plus fields whose
 * types depend on the category config.
 */
export type ConfigDocument = {
    _id: IdLike;
    [field: string]: unknown;
};

/** The Mongoose model methods helpers rely on, typed by returned document. */
export interface CategoryModel<TDoc extends ConfigDocument = ConfigDocument> {
    find(filter: MongoFilter): DistinctableQuery<TDoc[]>;
    findOne(filter: MongoFilter): PromiseLike<TDoc | null>;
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
