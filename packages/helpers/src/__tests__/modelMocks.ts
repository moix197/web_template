import { vi } from "vitest";
import type { IdLike } from "../types/dataTypes";
import type {
    CategoryModel,
    ConfigDocument,
    DistinctableQuery,
    LeanFindOneQuery,
    MembershipDocument,
    MembershipModel,
    NewMembershipRecord,
} from "../types/modelTypes";

function unexpected(method: string): never {
    throw new Error(`unexpected model.${method}() call`);
}

/** Typed model mock: every method throws unless overridden. */
export function makeCategoryModel<TDoc extends ConfigDocument = ConfigDocument>(
    overrides: Partial<CategoryModel<TDoc>> = {},
): CategoryModel<TDoc> {
    return {
        find: vi.fn<CategoryModel<TDoc>["find"]>(() => unexpected("find")),
        findOne: vi.fn<CategoryModel<TDoc>["findOne"]>(() => unexpected("findOne")),
        findById: vi.fn<CategoryModel<TDoc>["findById"]>(() => unexpected("findById")),
        distinct: vi.fn<CategoryModel<TDoc>["distinct"]>(() => unexpected("distinct")),
        deleteOne: vi.fn<CategoryModel<TDoc>["deleteOne"]>(() => unexpected("deleteOne")),
        deleteMany: vi.fn<CategoryModel<TDoc>["deleteMany"]>(() => unexpected("deleteMany")),
        create: vi.fn<CategoryModel<TDoc>["create"]>(() => unexpected("create")),
        ...overrides,
    };
}

/** In-memory membership document (what `new Membership(...)` yields). */
class FakeMembership {
    [field: string]: unknown;
    _id: IdLike = "000000000000000000000001";
    scope: string;
    scopeId: IdLike;
    userTenantId: IdLike;
    tenantId: IdLike;
    direct: boolean;
    taskCount: number;
    save = vi.fn(async () => this);

    constructor(record: NewMembershipRecord) {
        this.scope = record.scope;
        this.scopeId = record.scopeId;
        this.userTenantId = record.userTenantId;
        this.tenantId = record.tenantId;
        this.direct = record.direct;
        this.taskCount = record.taskCount;
    }
}

/** `memberships` model mock: constructible, statics throw unless overridden. */
export function makeMembershipModel(
    overrides: Partial<CategoryModel<MembershipDocument>> = {},
): MembershipModel {
    return Object.assign(FakeMembershipModelBase(), makeCategoryModel<MembershipDocument>(overrides));
}

function FakeMembershipModelBase(): new (record: NewMembershipRecord) => MembershipDocument {
    return class extends FakeMembership {};
}

/** A thenable `find()` result that also answers `.distinct()`. */
export function makeQuery<TResult>(
    result: TResult,
    distinct: unknown[] = [],
): DistinctableQuery<TResult> {
    return {
        then: (onFulfilled, onRejected) => Promise.resolve(result).then(onFulfilled, onRejected),
        distinct: vi.fn(async () => distinct),
    };
}

/** A `findOne()` query awaited directly; modifiers chain, `lean()` throws. */
export function makeFindOneQuery<TDoc>(
    settle: () => Promise<TDoc | null>,
): LeanFindOneQuery & PromiseLike<TDoc | null> {
    const query: LeanFindOneQuery & PromiseLike<TDoc | null> = {
        then: (onFulfilled, onRejected) => settle().then(onFulfilled, onRejected),
        sort: () => query,
        select: () => query,
        populate: () => query,
        skip: () => query,
        limit: () => query,
        session: () => query,
        lean: () => unexpected("lean"),
    };
    return query;
}
