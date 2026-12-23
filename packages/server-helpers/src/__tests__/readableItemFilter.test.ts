import { describe, it, expect, vi, beforeEach } from "vitest";
import { Types } from "mongoose";

// owner and admin hold global visibility; every other role is scoped.
vi.mock("@moix197/helpers/src/roleHelpers", () => ({
    roleHasGlobalVisibilityForCategory: (role: string) => role === "owner" || role === "admin",
}));

import { buildCallerVisibility, buildReadableItemFilter } from "../routeHelpers";

// Writes by id (update, bulkUpdate, delete, pdf extract, item-folder uploads)
// must match only items the caller could read: same visibility builder as
// getDataFromDb, ANDed into the tenant + data-scope filter.

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const PARENT = "64b7f0c2a1b2c3d4e5f6071c";
const ME = "64b7f0c2a1b2c3d4e5f6071b";

const projectsCfg = {
    data: { scope: "all" },
    visibility: {
        availableOptions: ["public", "private"],
        defaultVisibility: "private",
        rules: { public: { allowedRoles: ["*"] }, private: { allowCreator: true } },
    },
};
const commentsCfg = { data: { scope: "related" } };

function makeUserTenant(role: string, overrides: Record<string, unknown> = {}) {
    return { _id: ME, role, tenantId: { _id: TENANT, industry: "weddings" }, ...overrides };
}

/** memberships: scopeIds the caller is a member of, per scope; `comments.distinct("scope")`. */
function makeModels(memberOf: Record<string, string[]>, opts: { failMemberships?: boolean } = {}) {
    const find = vi.fn((query: { scope: string }) => ({
        distinct: async () => {
            if (opts.failMemberships) throw new Error("db down");
            return (memberOf[query.scope] ?? []).map((id) => new Types.ObjectId(id));
        },
    }));
    return {
        memberships: { find },
        comments: { distinct: vi.fn(async () => ["tasks"]) },
    };
}

const build = (
    category: string,
    cfgForCat: unknown,
    role: string,
    models: ReturnType<typeof makeModels>,
) =>
    buildReadableItemFilter({
        category,
        id: ITEM,
        cfgForCat,
        userTenant: makeUserTenant(role),
        userToken: { id: "u1" },
        models: models as never,
    });

/** `$in` ids of the membership path inside the ANDed visibility filter, as strings. */
function membershipIds(filter: Record<string, unknown>): string[] {
    const and = filter.$and as Array<Record<string, unknown>>;
    const or = and[0]!.$or as Array<Record<string, { $in: Types.ObjectId[] }>>;
    return or[0]!._id!.$in.map(String);
}

beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("buildReadableItemFilter: visibility-configured category (weddings projects)", () => {
    it.each(["owner", "admin"])("leaves %s (global visibility) with the tenant pin only", async (role) => {
        const models = makeModels({});
        expect(await build("projects", projectsCfg, role, models)).toEqual({ _id: ITEM, tenantId: TENANT });
        expect(models.memberships.find).not.toHaveBeenCalled();
    });

    it("lets a scoped role reach an item it is a member of", async () => {
        const filter = await build("projects", projectsCfg, "projectDirector", makeModels({ projects: [ITEM] }));
        expect(filter).toEqual(expect.objectContaining({ _id: ITEM, tenantId: TENANT }));
        expect(membershipIds(filter)).toEqual([ITEM]);
        // Visibility rules path: public for every role, private only for the creator.
        expect(JSON.stringify(filter.$and)).toContain('"visibility":"public"');
    });

    it("constrains a scoped role without membership to the rule-visible items only", async () => {
        const filter = await build("projects", projectsCfg, "projectDirector", makeModels({}));
        expect(membershipIds(filter)).toEqual([]);
        expect(JSON.stringify(filter.$and)).not.toContain(ITEM);
    });

    it("fails closed when the visibility builder throws", async () => {
        await expect(
            build("projects", projectsCfg, "projectDirector", makeModels({}, { failMemberships: true })),
        ).rejects.toThrow("We couldn't get the data");
    });

    it("fails closed without a membership id", async () => {
        await expect(
            buildReadableItemFilter({
                category: "projects",
                id: ITEM,
                cfgForCat: projectsCfg,
                userTenant: makeUserTenant("projectDirector", { _id: undefined }),
                userToken: { id: "u1" },
                models: makeModels({}) as never,
            }),
        ).rejects.toThrow("A workspace membership is required");
    });
});

describe("buildReadableItemFilter: related scope (comments)", () => {
    it("matches comments of a parent the caller can read", async () => {
        const filter = await build("comments", commentsCfg, "videographer", makeModels({ tasks: [PARENT] }));
        expect(filter).toEqual({
            _id: ITEM,
            tenantId: TENANT,
            $and: [{ $or: [{ scope: "tasks", scopeId: { $in: [new Types.ObjectId(PARENT)] } }] }],
        });
    });

    it("matches nothing when the caller can't read any parent", async () => {
        const filter = await build("comments", commentsCfg, "videographer", makeModels({}));
        expect(filter.$and).toEqual([{ _id: { $in: [] } }]);
    });

    it("leaves owners unconstrained", async () => {
        expect(await build("comments", commentsCfg, "owner", makeModels({}))).toEqual({ _id: ITEM, tenantId: TENANT });
    });
});

describe("buildReadableItemFilter: categories without visibility", () => {
    it("keeps the user-scoped filter unchanged and runs no visibility query", async () => {
        const models = makeModels({});
        expect(await build("interests", { data: {} }, "user", models))
            .toEqual({ _id: ITEM, tenantId: TENANT, userTenantId: ME });
        expect(models.memberships.find).not.toHaveBeenCalled();
    });

    it("rejects an invalid id before any query", async () => {
        const models = makeModels({});
        await expect(
            buildReadableItemFilter({
                category: "projects",
                id: { $ne: null },
                cfgForCat: projectsCfg,
                userTenant: makeUserTenant("projectDirector"),
                userToken: { id: "u1" },
                models: models as never,
            }),
        ).rejects.toThrow("A valid item id is required");
        expect(models.memberships.find).not.toHaveBeenCalled();
    });
});

describe("buildCallerVisibility reuse (bulkUpdate)", () => {
    it("reuses a precomputed visibility without querying again", async () => {
        const models = makeModels({ projects: [ITEM] });
        const visibility = await buildCallerVisibility({
            category: "projects",
            cfgForCat: projectsCfg,
            userTenant: makeUserTenant("projectDirector"),
            userToken: { id: "u1" },
            models: models as never,
        });
        models.memberships.find.mockClear();

        const filter = await buildReadableItemFilter({
            category: "projects",
            id: ITEM,
            cfgForCat: projectsCfg,
            userTenant: makeUserTenant("projectDirector"),
            userToken: { id: "u1" },
            models: models as never,
            visibility,
        });

        expect(filter.$and).toEqual([visibility.filter]);
        expect(models.memberships.find).not.toHaveBeenCalled();
    });
});
