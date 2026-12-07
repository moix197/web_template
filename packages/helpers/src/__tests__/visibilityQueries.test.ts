import { describe, it, expect, vi } from "vitest";
import { Types } from "mongoose";
import {
    buildVisibilityRulesQuery,
    buildMembershipBasedVisibilityQuery,
    buildRelatedItemVisibilityQuery,
    canUserAccessItem,
    canUserAccessItemWithMembership,
    DEFAULT_VISIBILITY_CONFIG,
    mergeVisibilityConfig,
    type VisibilityContext,
    type VisibilityConfig,
} from "../visibilitySystem";
import { readProperty } from "../propertyAccess";
import type { MongoFilter } from "../types/dataTypes";
import type { ModelRegistry } from "../types/modelTypes";
import { makeCategoryModel, makeFindOneQuery, makeMembershipModel } from "./modelMocks";

/** Top-level clauses of a visibility query (`$or` list, or the query itself). */
function clausesOf(query: MongoFilter): unknown[] {
    const or = query.$or;
    return Array.isArray(or) ? or : [query];
}

/** `clause.$and[index]` of a visibility clause. */
function andPart(clause: unknown, index: number): unknown {
    const and = readProperty(clause, "$and");
    return Array.isArray(and) ? and[index] : undefined;
}

// Reusable test fixtures
const userId = new Types.ObjectId();
const otherUserId = new Types.ObjectId();

function makeContext(
    overrides: Partial<VisibilityContext> = {}
): VisibilityContext {
    return {
        userId,
        userRole: "user",
        tenantId: new Types.ObjectId(),
        isTenantOwner: false,
        industry: "weddings",
        ...overrides,
    };
}

describe("buildVisibilityRulesQuery", () => {
    it("returns empty query for tenant owner", () => {
        const ctx = makeContext({ isTenantOwner: true });
        const query = buildVisibilityRulesQuery(DEFAULT_VISIBILITY_CONFIG, ctx);
        expect(query).toEqual({});
    });

    it("returns $or with conditions for non-owner user", () => {
        const ctx = makeContext({ userRole: "user" });
        const query = buildVisibilityRulesQuery(DEFAULT_VISIBILITY_CONFIG, ctx);

        // Should have $or since multiple visibility levels may be accessible
        expect(query).toHaveProperty("$or");
    });

    it("includes visibility match for public (role wildcard)", () => {
        const ctx = makeContext({ userRole: "viewer" });
        const query = buildVisibilityRulesQuery(DEFAULT_VISIBILITY_CONFIG, ctx);

        // The public rule has allowedRoles: ["*"], so any role should match
        const conditions = clausesOf(query);
        const publicMatch = conditions.find(
            (c) => readProperty(c, "visibility") === "public"
        );
        expect(publicMatch).toBeDefined();
    });

    it("includes createdBy/owner conditions for private visibility", () => {
        const ctx = makeContext({ userRole: "viewer" });
        const query = buildVisibilityRulesQuery(DEFAULT_VISIBILITY_CONFIG, ctx);

        const conditions = clausesOf(query);
        const privateMatch = conditions.find(
            (c) => readProperty(andPart(c, 0), "visibility") === "private"
        );
        expect(privateMatch).toBeDefined();

        // The $or inside $and should contain createdBy and owner
        const innerOr = readProperty(andPart(privateMatch, 1), "$or");
        expect(Array.isArray(innerOr)).toBe(true);
        const innerClauses: unknown[] = Array.isArray(innerOr) ? innerOr : [];
        const hasCreatedBy = innerClauses.some((c) => readProperty(c, "createdBy"));
        const hasOwner = innerClauses.some((c) => readProperty(c, "owner"));
        expect(hasCreatedBy).toBe(true);
        expect(hasOwner).toBe(true);
    });

    it("returns no-match query when no rules grant access", () => {
        const config: VisibilityConfig = {
            rules: {
                hidden: {
                    allowedRoles: [],
                    allowCreator: false,
                    allowOwner: false,
                    allowAssignees: false,
                    allowTenantOwner: true,
                },
            },
            availableOptions: ["hidden"],
            defaultVisibility: "hidden",
        };
        const ctx = makeContext({ isTenantOwner: false });
        const query = buildVisibilityRulesQuery(config, ctx);
        expect(query).toEqual({ visibility: { $in: [] } });
    });

    it("matches specific role in allowedRoles", () => {
        const config: VisibilityConfig = {
            rules: {
                admin_only: {
                    allowedRoles: ["admin"],
                    allowCreator: false,
                    allowOwner: false,
                    allowAssignees: false,
                },
            },
            availableOptions: ["admin_only"],
        };

        // Admin role should get direct visibility match
        const adminCtx = makeContext({ userRole: "admin" });
        const adminQuery = buildVisibilityRulesQuery(config, adminCtx);
        expect(adminQuery).toEqual({ visibility: "admin_only" });

        // Non-admin gets no access
        const userCtx = makeContext({ userRole: "user" });
        const userQuery = buildVisibilityRulesQuery(config, userCtx);
        expect(userQuery).toEqual({ visibility: { $in: [] } });
    });
});

describe("canUserAccessItem", () => {
    it("tenant owner can always access", () => {
        const ctx = makeContext({ isTenantOwner: true });
        const result = canUserAccessItem(
            "private",
            DEFAULT_VISIBILITY_CONFIG,
            ctx,
            { createdBy: otherUserId }
        );
        expect(result).toBe(true);
    });

    it("creator can access private item", () => {
        const ctx = makeContext({ userId, isTenantOwner: false });
        const result = canUserAccessItem(
            "private",
            DEFAULT_VISIBILITY_CONFIG,
            ctx,
            { createdBy: userId }
        );
        expect(result).toBe(true);
    });

    it("owner can access private item", () => {
        const ctx = makeContext({ userId, isTenantOwner: false });
        const result = canUserAccessItem(
            "private",
            DEFAULT_VISIBILITY_CONFIG,
            ctx,
            { owner: userId }
        );
        expect(result).toBe(true);
    });

    it("assignee can access private item", () => {
        const ctx = makeContext({ userId, isTenantOwner: false });
        const result = canUserAccessItem(
            "private",
            DEFAULT_VISIBILITY_CONFIG,
            ctx,
            {
                assignees: [
                    { subjectId: userId, subjectModel: "UserTenant" },
                ],
            }
        );
        expect(result).toBe(true);
    });

    it("random user cannot access private item", () => {
        const ctx = makeContext({ userId, isTenantOwner: false });
        const result = canUserAccessItem(
            "private",
            DEFAULT_VISIBILITY_CONFIG,
            ctx,
            {
                createdBy: otherUserId,
                owner: otherUserId,
                assignees: [
                    { subjectId: otherUserId, subjectModel: "UserTenant" },
                ],
            }
        );
        expect(result).toBe(false);
    });

    it("any role can access public item", () => {
        const ctx = makeContext({
            userId,
            userRole: "viewer",
            isTenantOwner: false,
        });
        const result = canUserAccessItem(
            "public",
            DEFAULT_VISIBILITY_CONFIG,
            ctx,
            { createdBy: otherUserId }
        );
        expect(result).toBe(true);
    });

    it("returns false for unknown visibility level", () => {
        const ctx = makeContext({ isTenantOwner: false });
        const result = canUserAccessItem(
            "nonexistent",
            DEFAULT_VISIBILITY_CONFIG,
            ctx,
            { createdBy: userId }
        );
        expect(result).toBe(false);
    });

    it("hidden items only accessible by tenant owner", () => {
        const nonOwnerCtx = makeContext({
            userId,
            isTenantOwner: false,
        });
        expect(
            canUserAccessItem("hidden", DEFAULT_VISIBILITY_CONFIG, nonOwnerCtx, {
                createdBy: userId,
            })
        ).toBe(false);

        const ownerCtx = makeContext({ isTenantOwner: true });
        expect(
            canUserAccessItem("hidden", DEFAULT_VISIBILITY_CONFIG, ownerCtx, {
                createdBy: otherUserId,
            })
        ).toBe(true);
    });

    it("assignee with wrong subjectModel is not granted access", () => {
        const ctx = makeContext({ userId, isTenantOwner: false });
        const result = canUserAccessItem(
            "private",
            DEFAULT_VISIBILITY_CONFIG,
            ctx,
            {
                assignees: [
                    { subjectId: userId, subjectModel: "WrongModel" },
                ],
            }
        );
        expect(result).toBe(false);
    });
});

describe("mergeVisibilityConfig", () => {
    it("returns defaults when no industry config", () => {
        const config = mergeVisibilityConfig();
        expect(config.availableOptions).toEqual(
            DEFAULT_VISIBILITY_CONFIG.availableOptions
        );
        expect(config.defaultVisibility).toBe("private");
    });

    it("overrides rules from industry config", () => {
        const config = mergeVisibilityConfig({
            rules: {
                custom: {
                    allowedRoles: ["admin"],
                    allowCreator: true,
                },
            },
        });
        expect(config.rules.custom).toBeDefined();
        // Default rules still present
        expect(config.rules.private).toBeDefined();
    });
});

// A memberships model whose queries reject, as on a DB outage.
function makeFailingModels(): ModelRegistry {
    const fail = () => Promise.reject(new Error("db down"));
    return {
        memberships: makeMembershipModel({
            find: () => ({ then: (_ok, onRejected) => fail().then(undefined, onRejected), distinct: fail }),
            findOne: () => makeFindOneQuery(fail),
        }),
        comments: makeCategoryModel({ distinct: fail }),
    };
}

describe("visibility builders fail closed on lookup errors", () => {
    it("membership-based query rethrows instead of a creator/owner fallback", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        await expect(
            buildMembershipBasedVisibilityQuery(
                makeContext(),
                "projects",
                makeFailingModels(),
                DEFAULT_VISIBILITY_CONFIG
            )
        ).rejects.toThrow("db down");
    });

    it("related-item query matches nothing", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        await expect(
            buildRelatedItemVisibilityQuery(makeContext(), "comments", {}, makeFailingModels())
        ).resolves.toEqual({ _id: { $in: [] } });
    });

    it("membership access check denies", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        await expect(
            canUserAccessItemWithMembership(
                "hidden",
                DEFAULT_VISIBILITY_CONFIG,
                makeContext(),
                { _id: new Types.ObjectId(), createdBy: otherUserId },
                "projects",
                makeFailingModels()
            )
        ).resolves.toBe(false);
    });
});
